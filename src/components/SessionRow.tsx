import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { plural } from '../core/basics';
import { timeOfDayShort, weekdayDayMonthYear } from '../core/calendar';
import type { AnalysisFrom } from '../core/parentPage';
import type { Activity } from '../core/activities';
import { PREVIEW_MAX_POINTS } from '../core/displayConfig';
import { parseGpx } from '../core/gpxParser';
import { createHeldCache } from '../core/heldCache';
import { launchMark } from '../core/launchTiming';
import { smoothHeartRate } from '../core/heartRate';
import { heartRatePointsFrom } from '../core/heartRateSession';
import type { ShareView } from '../core/shareImage';
import { getSportProfile, hasPositions, sportFamily, sportTreatment, type SportFamily } from '../core/sportProfiles';
import { coloredSegments } from '../core/trackColor';
import { formatDecimal, formatDuration, formatMeters, formatShortDuration, formatLandSpeed, formatSpeed, formatDistanceAuto } from '../core/units';
import { heartRatePreviewPath, repsDone } from '../land/heartRateSession';
import { useOpenSession } from '../hooks/useLibraryNavigation';
import { useNearViewport } from '../hooks/useNearViewport';
import { readSessionGpx, removeSession, updateSessionRecord } from '../hooks/useSessionLibrary';
import { activitySpeedRanges, effectiveDistanceUnit, effectiveSpeedUnit } from '../hooks/useSportSettings';
import { useDeletesToTrash } from '../hooks/useTrash';
import { previewImageStore } from '../library/previewImageStore';
import { previewImageKey, type PreviewMeta } from '../library/previewImages';
import { previewStore } from '../library/previewStore';
import { previewFingerprint, previewKey, roundPreviewPoints, type PreviewTrack } from '../library/previewTracks';
import type { LibrarySession } from '../library/record';
import { readRenameDraft, sessionDisplayName } from '../library/sessionName';
import { summaryMovingSpeedMs } from '../library/shareStats';
import { sessionSpeedRange, type SessionColorTrack } from '../library/sessionTrack';
import { runInWorker } from '../library/trackWorkerClient';
import { trashDeleteButton } from '../library/trash';
import { heartOriginOf } from '../library/watchHeart';
import ActivitySelect, { ActivitySheet } from './ActivitySelect';
import { TRACK_PREVIEW, thinForPreview } from './drawTrackPreview';
import { HEART_RATE_COLOR } from './heartRateColors';
import ListRow from './ListRow';
import SessionRenameField from './SessionRenameField';
import { TrackPreviewFrame, TrackPreviewImage, TrackPreviewStatus } from './TrackPreviewFrame';
import Button from './ui/Button';
import { useTrackPreviewImage, type KeptTrackPreview, type TrackPreviewFrameParts, type TrackPreviewPaint } from './useTrackPreviewImage';
import './SessionRow.css';

/**
 * Ligne d'une session réalisée (`ListRow`, lot 282), avec sa vignette (carte,
 * ou courbe de FC sans trace) et ses actions (classer, renommer, supprimer) :
 * celle de la bibliothèque d'une famille (`SessionLibrary`) et de la dernière
 * activité de la page Sport et de la page des activités récentes (`RecentActivities`, lots 285 et 285b), sortie
 * de la bibliothèque pour être la même aux deux endroits. Les vignettes
 * déjà dessinées sont gardées ici, communes aux deux pages.
 */


/** Chiffres d'une ligne, selon le traitement de son calcul. */
const rowStats = (session: LibrarySession, activity: Activity | null): string[] => {
  const { summary } = session.record;
  // Sans trace (muscu, lot I du 25/10) : durée, FC moyenne et max, répétitions ; ni distance ni vitesse.
  if (session.record.sport !== null && !hasPositions(session.record.sport)) {
    const stats = [formatDuration(summary.endMs - summary.startMs)];
    // Nuit du test « FC de nuit » (lot 213) : sa FC la plus basse (le nom de l'activité est déjà sur la ligne).
    if (summary.night?.lowBpm != null) return [...stats, `creux ${Math.round(summary.night.lowBpm)} bpm`];
    if (summary.heartRate) stats.push(`FC moy. ${summary.heartRate.avgBpm}`, `FC max ${summary.heartRate.maxBpm}`);
    const reps = repsDone(session.record.intervals);
    if (reps > 0) stats.push(`${reps} rép.`);
    return stats;
  }
  const distanceUnit = activity ? effectiveDistanceUnit(activity) : 'km';
  const stats = [formatDuration(summary.endMs - summary.startMs), formatDistanceAuto(summary.distanceM, distanceUnit)];
  if (activity === null) return stats;
  if (sportTreatment(activity.base) === 'voile') {
    stats.push(`max ${formatSpeed(summary.maxSpeedMs, effectiveSpeedUnit(activity))}`);
    if (summary.maneuverCount !== undefined) stats.push(plural(summary.maneuverCount, 'manœuvre'));
  } else if (sportTreatment(activity.base) === 'surf') {
    // Vagues, plus longue vague ; sur foil, le plus long vol.
    if (summary.waveCount !== undefined) stats.push(`${summary.waveCount} vague${summary.waveCount > 1 ? 's' : ''}`);
    if (summary.longestWaveM != null) stats.push(`plus longue ${Math.round(summary.longestWaveM)} m`);
    if (summary.longestFlightS != null) stats.push(`vol ${formatShortDuration(summary.longestFlightS)}`);
  } else if (summary.test?.effortS !== undefined) {
    // Test de VO2max (263b) : sa VO2max, sinon l'effort interrompu, et la distance de l'effort.
    const { vo2, effortM, effortS } = summary.test;
    stats.push(vo2 != null ? `VO2 max ${formatDecimal(vo2, 0)}` : 'effort interrompu');
    if (effortM != null) stats.push(vo2 != null ? `${formatMeters(effortM)} en ${Math.round(effortS / 60)} min` : formatMeters(effortM));
  } else if (summary.test) {
    // Test guidé : FC max (tenue, si la FC vient de la montre) et vitesse du dernier palier tenu.
    const hrMaxBpm = heartOriginOf(session.record) === 'montre' ? summary.test.hrHeldBpm ?? null : summary.test.hrMaxBpm;
    if (hrMaxBpm !== null) stats.push(`FC max ${hrMaxBpm}`);
    if (summary.test.lastStepSpeedMs !== null) stats.push(formatLandSpeed(summary.test.lastStepSpeedMs, effectiveSpeedUnit(activity), distanceUnit));
  } else {
    const movingSpeedMs = summaryMovingSpeedMs(summary);
    if (movingSpeedMs !== null && movingSpeedMs > 0) {
      stats.push(formatLandSpeed(movingSpeedMs, effectiveSpeedUnit(activity), distanceUnit));
    }
    if (summary.elevationGainM !== null) stats.push(`D+ ${Math.round(summary.elevationGainM)} m`);
  }
  // Répétitions du compteur, quand la session en a (fractionné).
  const reps = repsDone(session.record.intervals);
  if (reps > 0) stats.push(`${reps} rép.`);
  return stats;
};

/** Courbes de FC des vignettes sans trace (muscu), déjà calculées : comme `previewCache`. */
const heartPreviewCache = new Map<string, string | null>();

/** Vignette d'une séance dont le GPX n'a aucune mesure de FC (chronométrée, lot 210) : « Sans FC ». */
const NO_HEART_RATE = '';

/** Cadre de la courbe de FC d'une vignette, en unités du dessin (étiré à la vignette). */
const HEART_PREVIEW_VIEW = { width: 200, height: 100 } as const;

/**
 * Vignette d'une session sans trace (muscu, lot I du 25/10, question 1 : la
 * courbe de FC à la place de la carte), lue quand la ligne approche de
 * l'écran, une fois ; un toucher ouvre l'analyse, comme la carte. Un GPX sans
 * aucune mesure de FC (séance chronométrée, lot 210) : « Sans FC ».
 */
function SessionHeartRatePreview({ session, folderLabel, onOpen }: { session: LibrarySession; folderLabel: string | null; onOpen: () => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const { file } = session;
  const sport = session.record.sport;
  const cacheKey = `${folderLabel}|${file}|${sport}`;
  const near = useNearViewport(frame, heartPreviewCache.has(cacheKey), TRACK_PREVIEW.preloadMargin);
  const [path, setPath] = useState<string | null | undefined>(() => heartPreviewCache.get(cacheKey));

  useEffect(() => {
    if (!near || heartPreviewCache.has(cacheKey) || sport === null) return;
    let cancelled = false;
    void (async () => {
      const gpx = await readSessionGpx(file);
      if (cancelled) return;
      let drawn: string | null = null;
      try {
        if (gpx !== null) {
          const points = heartRatePointsFrom(parseGpx(gpx).timedPoints);
          const { smoothS, gapS } = getSportProfile(sport).heartRate;
          drawn = points.length > 0 && points.every((p) => p.hr === undefined)
            ? NO_HEART_RATE
            : heartRatePreviewPath(points, smoothHeartRate(points, smoothS, gapS), HEART_PREVIEW_VIEW.width, HEART_PREVIEW_VIEW.height, PREVIEW_MAX_POINTS);
        }
      } catch {
        drawn = null;
      }
      heartPreviewCache.set(cacheKey, drawn);
      setPath(drawn);
    })();
    return () => { cancelled = true; };
  }, [near, file, sport, cacheKey]);

  return (
    <TrackPreviewFrame ref={frame} label="Ouvrir l'analyse" onOpen={onOpen}>
      {path ? (
        <svg viewBox={`0 0 ${HEART_PREVIEW_VIEW.width} ${HEART_PREVIEW_VIEW.height}`} preserveAspectRatio="none" aria-hidden="true"
          className="session-row__heart-curve">
          <path d={path} fill="none" stroke={HEART_RATE_COLOR} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
      ) : (
        <TrackPreviewStatus>{path === NO_HEART_RATE ? 'Sans FC' : path === null ? 'Courbe indisponible' : 'FC…'}</TrackPreviewStatus>
      )}
    </TrackPreviewFrame>
  );
}


/** Ce qu'une vignette dessine : son emprise et ses bornes de couleur (`useTrackPreviewImage`). */
type DrawnPreview = PreviewMeta & { minMs: number; maxMs: number };
/**
 * Ce qu'il faut savoir d'une trace pour cadrer et colorer sa vignette :
 * emprise et, en voile, bornes suggérées par l'allure. La clé tient tout ce
 * dont la trace dépend ; un GPX rangé n'est jamais réécrit.
 */
const previewMeta = new Map<string, PreviewMeta>();
const PREVIEW_META_MAX = 400;

/**
 * Points des vignettes déjà calculées (E-O7) : revenir sur la bibliothèque, ou
 * changer de bornes ou de taille, ne relit ni ne réanalyse le GPX. Chaque
 * trace est gardée réduite au zoom de sa vignette (`zoom`, `Infinity` pour les
 * points entiers tirés du GPX) ; une vignette d'un zoom plus fort relit le
 * GPX. Au plus `PREVIEW_POINTS_MAX` points en tout, les moins récents oubliés
 * d'abord. D'un lancement à l'autre, les traces réduites sont gardées sur
 * l'appareil (`previewStore`, lot 118) : au lancement suivant, une vignette
 * trouvée là se dessine sans relire le GPX.
 */
const previewPoints = new Map<string, { points: SessionColorTrack['points']; zoom: number }>();
const PREVIEW_POINTS_MAX = 400_000;
let previewPointCount = 0;

/** Garde et rend l'emprise de `key` : l'objet déjà gardé s'il y en a un, un autre ferait redessiner la vignette. */
const rememberMeta = (key: string, found: PreviewMeta): PreviewMeta => {
  const meta = previewMeta.get(key) ?? { bounds: found.bounds, suggested: found.suggested };
  previewMeta.delete(key);
  if (previewMeta.size >= PREVIEW_META_MAX) previewMeta.delete(previewMeta.keys().next().value!);
  previewMeta.set(key, meta);
  return meta;
};

const rememberPoints = (key: string, points: SessionColorTrack['points'], zoom: number): void => {
  previewPointCount -= previewPoints.get(key)?.points.length ?? 0;
  previewPoints.delete(key);
  previewPoints.set(key, { points, zoom });
  previewPointCount += points.length;
  for (const [oldest, entry] of previewPoints) {
    if (previewPointCount <= PREVIEW_POINTS_MAX || oldest === key) break;
    previewPoints.delete(oldest);
    previewPointCount -= entry.points.length;
  }
};

/**
 * Vignettes dessinées (PNG en adresse d'objet), en mémoire le temps de la
 * page. La clé (`previewImageKey`) tient la session, la trace, la taille, la
 * densité de l'écran, le thème économe et les bornes de couleur ; une
 * vignette affichée n'est jamais libérée. D'un lancement à l'autre, l'image
 * finie (trace sur son fond, toutes tuiles présentes) est gardée sur
 * l'appareil sous la même clé (`previewImageStore`, lot 121), jamais dans la
 * fiche ; en économe, rien n'est gardé (pas de fond à attendre).
 */
const previewImages = createHeldCache<string>(200, (url) => URL.revokeObjectURL(url));

/**
 * Vignette carte d'une session, toujours affichée à droite de ses chiffres :
 * quand la ligne approche de l'écran, le GPX est relu une fois, et la trace,
 * réduite au demi-pixel près à l'échelle de la vignette, est dessinée sur son
 * fond en une image fixe (`drawTrackPreview`), au cadrage et à la coloration
 * de l'analyse ; redessinée seulement si la vignette change de taille ou la
 * trace de bornes. Aucune carte vivante : une longue bibliothèque reste
 * légère. Un toucher ouvre l'analyse. En économe (décision du 28/10), la
 * trace seule, sur le fond noir des cartes de la page, sans le plan d'OSM.
 */
function SessionPreviewMap({ session, activity, family, folderLabel, onOpen }: {
  session: LibrarySession;
  activity: Activity | null;
  family: SportFamily;
  /** Dossier mémoire en service : un autre dossier peut avoir un fichier de même nom. */
  folderLabel: string | null;
  onOpen: () => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const { file } = session;
  const sport = session.record.sport;
  // Repère de temps (lot 272a) : première ligne de session montée.
  useEffect(() => launchMark('ligne-montee'), []);
  const referenceOverrideMs = session.record.analysis?.referenceSpeedMs ?? null;
  const cacheKey = `${folderLabel}|${file}|${sport}|${referenceOverrideMs}|${family}`;
  /** Clé et empreinte de la trace gardée sur l'appareil. */
  const storeKey = previewKey(folderLabel, file);
  const { startMs, endMs, pointCount } = session.record.summary;
  const fingerprint = previewFingerprint({ sport, referenceOverrideMs, family, summary: { startMs, endMs, pointCount } });
  /** Emprise et bornes suggérées tirées du GPX par cette vignette, pour sa clé. */
  const [loaded, setLoaded] = useState<{ key: string; meta: PreviewMeta } | null>(null);
  const meta = previewMeta.get(cacheKey) ?? (loaded?.key === cacheKey ? loaded.meta : null);
  // Déjà calculée, rien à attendre.
  const near = useNearViewport(frame, meta !== null, TRACK_PREVIEW.preloadMargin);
  /** Emprise introuvable : GPX manquant ou illisible. */
  const [failed, setFailed] = useState(false);

  /**
   * Trace de la vignette, gardée pour elle : celle gardée sur l'appareil si
   * elle est réduite à `minZoom` ou plus fin, sinon tirée du GPX comme
   * l'analyse la calcule (points entiers, zoom `Infinity`) ; `null` si elle
   * manque ou est illisible.
   */
  const loadTrack = useCallback(async (minZoom: number): Promise<PreviewTrack | null> => {
    const kept = await previewStore.stored(storeKey, fingerprint);
    if (kept && kept.zoom >= minZoom) {
      rememberMeta(cacheKey, kept);
      rememberPoints(cacheKey, kept.points, kept.zoom);
      return kept;
    }
    const gpx = await readSessionGpx(file);
    if (gpx === null) return null;
    try {
      // Hors du fil de l'affichage, sur la file du fond (lot 245) : une longue trace ne fige plus le défilement.
      const track = await runInWorker('colorTrack', gpx, { sport, referenceOverrideMs, family });
      if (!track) return null;
      rememberMeta(cacheKey, track);
      // Points entiers, réduits au premier dessin.
      rememberPoints(cacheKey, track.points, Infinity);
      return { ...track, zoom: Infinity };
    } catch {
      return null;
    }
  }, [file, sport, referenceOverrideMs, family, cacheKey, storeKey, fingerprint]);

  useEffect(() => {
    if (!near || meta) return undefined;
    let cancelled = false;
    void (async () => {
      // Gardée avec l'image finie, sans attendre le document des traces (lot 272b) ; sinon toute trace gardée convient,
      // quel que soit son zoom.
      const found = await previewImageStore.meta(storeKey, fingerprint) ?? await loadTrack(0);
      if (cancelled) return;
      if (found) setLoaded({ key: cacheKey, meta: rememberMeta(cacheKey, found) });
      else setFailed(true);
    })();
    return () => { cancelled = true; };
  }, [near, meta, cacheKey, storeKey, fingerprint, loadTrack]);

  const range = useMemo(
    () => (meta ? sessionSpeedRange(session.record, activity ? activitySpeedRanges(activity) : null, family, meta.suggested) : null),
    [meta, session, activity, family]
  );
  const minMs = range?.minMs ?? null;
  const maxMs = range?.maxMs ?? null;

  /**
   * Points réduits une fois au zoom de la vignette, puis gardés ainsi ; arrondis avant le premier dessin à la
   * précision gardée sur l'appareil, pour que le lancement suivant dessine la même image. Tirés du GPX, ils y sont gardés.
   */
  const thinned = useCallback((stored: { points: SessionColorTrack['points']; zoom: number }, view: ShareView, shown: PreviewMeta): SessionColorTrack['points'] => {
    if (stored.zoom === view.zoom) return stored.points;
    const points = roundPreviewPoints(thinForPreview(stored.points, view));
    rememberPoints(cacheKey, points, view.zoom);
    if (stored.zoom === Infinity) void previewStore.keep(storeKey, fingerprint, { zoom: view.zoom, bounds: shown.bounds, suggested: shown.suggested, points });
    return points;
  }, [cacheKey, storeKey, fingerprint]);

  /** Ce que la vignette dessine : emprise, allure et bornes de couleur ; rien tant qu'il en manque. */
  const drawn = useMemo<DrawnPreview | null>(
    () => (meta && minMs !== null && maxMs !== null ? { ...meta, minMs, maxMs } : null),
    [meta, minMs, maxMs]
  );
  const imageKey = useCallback(
    (parts: TrackPreviewFrameParts, { minMs, maxMs }: DrawnPreview) => previewImageKey({ cacheKey, fingerprint, ...parts, minMs, maxMs }),
    [cacheKey, fingerprint]
  );
  const paint = useCallback(async (view: ShareView, shown: DrawnPreview, signal: AbortSignal): Promise<TrackPreviewPaint | null> => {
    let stored = previewPoints.get(cacheKey);
    if (!stored || stored.zoom < view.zoom) {
      // Zoom de la trace rendue, pas `Infinity` d'office : celle gardée sur l'appareil est déjà réduite.
      const track = await loadTrack(view.zoom);
      stored = track ? { points: track.points, zoom: track.zoom } : undefined;
    }
    // Dessin abandonné : rien n'est réduit ni gardé au zoom de son ancien cadrage (le hook n'en fait rien).
    if (signal.aborted) return null;
    if (!stored) return null;
    return { segments: coloredSegments(thinned(stored, view, shown), { minMs: shown.minMs, maxMs: shown.maxMs }) };
  }, [cacheKey, loadTrack, thinned]);
  /** Image finie gardée d'un lancement à l'autre (`previewImageStore`, lot 121). */
  const kept = useMemo<KeptTrackPreview<DrawnPreview>>(() => ({
    read: (key) => previewImageStore.stored(storeKey, key),
    write: (key, png, { bounds, suggested }) => void previewImageStore.keep(storeKey, key, png, { fp: fingerprint, bounds, suggested }),
  }), [storeKey, fingerprint]);
  const drawing = useTrackPreviewImage(frame, {
    source: drawn,
    cache: previewImages,
    imageKey,
    paint,
    kept,
  });

  return (
    <TrackPreviewFrame ref={frame} label="Ouvrir l'analyse" onOpen={onOpen}>
      {drawing.image
        ? <TrackPreviewImage src={drawing.image} withMap={drawing.withMap} />
        : <TrackPreviewStatus>{failed || drawing.failed ? 'Carte indisponible' : 'Carte…'}</TrackPreviewStatus>}
    </TrackPreviewFrame>
  );
}

/**
 * Ligne d'une session. Mémorisée, rappels stables : un balayage de la
 * bibliothèque ne redessine que les lignes dont la fiche change (E-O1).
 */
const SessionRow = memo(function SessionRow({
  session, activity, activities, family, from, folderLabel, confirming, onAskDelete, onCancelDelete, accent,
}: {
  session: LibrarySession;
  activity: Activity | null;
  /** Toutes les activités, pour classer une session. */
  activities: Activity[];
  family: SportFamily;
  /** Filtre d'activité de la liste, ou activités récentes (`FROM_RECENT`), rendu au retour de l'analyse. */
  from: AnalysisFrom;
  folderLabel: string | null;
  confirming: boolean;
  onAskDelete: (file: string) => void;
  onCancelDelete: () => void;
  /** Couleur du liseré gauche, sinon celle de la page (`ListRow`) : liste mêlant les familles. */
  accent?: string;
}) {
  const openSession = useOpenSession();
  /** Programme Windows : la session part à la corbeille, et le bouton de confirmation le dit. */
  const toTrash = useDeletesToTrash();
  const { record } = session;
  const { startMs } = record.summary;
  const unclassified = record.sport === null;
  /** Nom en cours de saisie ; `null` hors renommage. */
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  /** Activité demandée avant l'analyse d'une session à classer. */
  const [asking, setAsking] = useState(false);

  /**
   * Ouvre l'analyse. Une session à classer (le fichier ne dit pas son
   * activité) la demande d'abord : sans elle, le module et ses seuils
   * seraient pris au hasard. Une fiche en lecture seule ne peut pas la
   * garder : la session s'ouvre dans le module de la page, comme avant.
   */
  const open = () => {
    if (unclassified && !session.readOnly) setAsking(true);
    else openSession(session.file, family, from);
  };
  const classifyAndOpen = (chosen: Activity) => {
    setAsking(false);
    updateSessionRecord(session.file, { sport: chosen.base, activityId: chosen.id });
    openSession(session.file, sportFamily(chosen.base));
  };

  /** Nom montré : le nom saisi, sinon « Activité · Lieu », sinon l'activité (lot 215). */
  const shownName = sessionDisplayName(record, activity?.name ?? null);
  /** « Renommer » : un nom libre, ou « Activité · Lieu » qui corrige le lieu (`readRenameDraft`). */
  const saveName = () => {
    if (nameDraft === null) return;
    updateSessionRecord(session.file, readRenameDraft(nameDraft, record, activity?.name ?? null));
    setNameDraft(null);
  };

  return (
    <ListRow
      name={record.name}
      activity={activity}
      // Sans nom saisi : « Activité · Lieu » à la place de l'activité, la date à côté.
      label={activity ? (record.name ? activity.name : shownName) : 'À classer'}
      date={<>{weekdayDayMonthYear(startMs)} · {timeOfDayShort(startMs)}</>}
      stats={rowStats(session, activity).join(' · ')}
      onOpen={open}
      accent={accent}
      preview={record.sport !== null && !hasPositions(record.sport)
        ? <SessionHeartRatePreview session={session} folderLabel={folderLabel} onOpen={open} />
        : <SessionPreviewMap session={session} activity={activity} family={family} folderLabel={folderLabel} onOpen={open} />}
      sheet={asking && (
        <ActivitySheet
          activities={activities}
          value={null}
          heading={{ title: 'Quelle activité ?', hint: "Le fichier ne la dit pas : choisissez-la avant l'analyse. Elle reste dans la fiche de la session." }}
          onChoose={classifyAndOpen}
          onClose={() => setAsking(false)} />
      )}
      actions={nameDraft !== null ? (
        <>
          <SessionRenameField value={nameDraft} onChange={setNameDraft} onSave={saveName} onCancel={() => setNameDraft(null)}
            className="ui-field ui-field--s lib-row__rename" />
        </>
      ) : (
        <>
          {unclassified && !session.readOnly && (
            <ActivitySelect
              activities={activities}
              value={null}
              placeholder="Classer…"
              label="Classer la session"
              onChange={(chosen) => updateSessionRecord(session.file, { sport: chosen.base, activityId: chosen.id })} />
          )}
          {!session.readOnly && !confirming && (
            <Button size="s" variant="ghost" onClick={() => setNameDraft(shownName ?? '')}>Renommer</Button>
          )}
          {!session.readOnly && (confirming ? (
            <>
              <Button size="s" variant="danger" onClick={() => void removeSession(session.file)}>{trashDeleteButton(toTrash, 'Confirmer')}</Button>
              <Button size="s" variant="ghost" onClick={onCancelDelete}>Annuler</Button>
            </>
          ) : (
            <Button size="s" variant="ghost" onClick={() => onAskDelete(session.file)}>Supprimer</Button>
          ))}
        </>
      )}>
      {record.notes?.comment && <span className="lib-row__note">{record.notes.comment}</span>}
      {session.warning && <span className="lib-row__warning">{session.warning}</span>}
    </ListRow>
  );
});

export default SessionRow;
