import { plainError } from '../platform/errorText';
import { useEffect, useRef, useState } from 'react';
import { FAMILY_LABEL, sessionActivity, type Activity } from '../core/activities';
import { shareableStats, speedShareLegend } from '../core/shareImage';
import { getSportProfile, hasActiveThreshold, hasPositions, sportFamily, sportTreatment } from '../core/sportProfiles';
import { coloredSegments } from '../core/trackColor';
import { librarySession, summarizeGpxText } from '../hooks/useSessionLibrary';
import { activitySpeedRanges, effectiveDistanceUnit, effectiveFoil, effectiveSpeedUnit, readStoredActivities } from '../hooks/useSportSettings';
import { sessionFileLabel } from '../library/sessionName';
import { shareLabels, summaryShareStats } from '../library/shareStats';
import { sessionFoil } from '../library/summaryOptions';
import { safeFileName } from '../platform/files';
import { sessionSpeedRange } from '../library/sessionTrack';
import { runInWorker } from '../library/trackWorkerClient';
import ShareDialog from './ShareDialog';
import SessionShareEntries from './SessionShareEntries';
import { sessionGpxExport, shareGpxText } from './sessionGpxShare';
import type { TrackSegment } from './TrackSegmentsLayer';
import MoreMenu from './ui/MoreMenu';

type Prepared = {
  segments: TrackSegment[];
  props: Omit<Parameters<typeof ShareDialog>[0], 'segments' | 'onClose'>;
};

interface SavedSessionShareProps {
  /** Le GPX de la session. */
  gpx: string;
  activity: Activity;
  /** Nom du GPX ; celui de la mémoire si elle y est rangée (`libraryFile`). */
  fileName: string;
  /** Rangée dans la mémoire : sa fiche donne le nom, l'allure imposée, les bornes et le résumé. */
  libraryFile: string | null;
}

/**
 * Menu « … » des cartes de fin d'enregistrement (« Session terminée »,
 * « Rangement impossible », session interrompue) : « Partager l'image » ouvre la même fenêtre que dans
 * l'analyse (`ShareDialog`), la trace colorée comme l'analyse la colorerait
 * (`sessionColorTrack`, calculée hors du fil de l'affichage) et les chiffres du résumé (`summaryShareStats`) : celui
 * de la fiche si la session est rangée, sinon calculé sur le GPX avec les
 * réglages de son activité.
 */
function SavedSessionShare({ gpx, activity, fileName, libraryFile }: SavedSessionShareProps) {
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Phrase d'un partage de la trace tombé en téléchargement (navigateur sans partage de fichier). */
  const [note, setNote] = useState<string | null>(null);

  /**
   * Demande en cours : la trace colorée arrive du worker, une réponse d'une demande dépassée (menu rouvert) ou
   * arrivée après la disparition de la carte est jetée.
   */
  const request = useRef(0);
  useEffect(() => () => { request.current = -1; }, []);

  const open = async () => {
    setError(null);
    setNote(null);
    const id = ++request.current;
    try {
      const record = libraryFile === null ? undefined : librarySession(libraryFile)?.record;
      const sport = record?.sport ?? activity.base;
      const family = sportFamily(sport);
      // Hors de la mémoire : calculé avec les réglages de l'activité, comme la fiche le sera (E-B12).
      const summary = record?.summary ?? await summarizeGpxText(gpx, sport, activity.id);
      // Sans trace (muscu) : les chiffres seuls, sans carte.
      const withTrack = hasPositions(sport);
      // Hors du fil de l'affichage, sur la file du fond (lot 245).
      const track = withTrack ? await runInWorker('colorTrack', gpx, { sport, referenceOverrideMs: record?.analysis?.referenceSpeedMs ?? null, family }) : null;
      if (request.current !== id) return;
      if ((withTrack && track === null) || summary === null) throw new Error('trace trop courte.');
      const range = track ? sessionSpeedRange(record ?? { analysis: null, sport }, activity ? activitySpeedRanges(activity) : null, family, track.suggested) : null;
      const labels = shareLabels(record?.name ?? null, activity.name, FAMILY_LABEL[family], summary.startMs, libraryFile ?? fileName, record?.place);
      const units = { speed: effectiveSpeedUnit(activity), distance: effectiveDistanceUnit(activity) };
      // Foil de la session, sinon celui de l'activité : « Temps en vol » au lieu de « Temps actif ».
      const foil = sessionFoil(record, effectiveFoil(activity));
      setPrepared({
        segments: track && range ? coloredSegments(track.points, range) : [],
        props: {
          legend: track && range ? speedShareLegend(range, units.speed, units.distance) : null,
          family,
          file: record && libraryFile !== null ? libraryFile : undefined,
          // Choix de partage gardés par activité : celle où la fiche est rangée (`sessionActivity`).
          activityId: (record ? sessionActivity(readStoredActivities(), record.activityId, record.sport)?.id : null) ?? activity.id,
          title: labels.title,
          subtitle: labels.subtitle,
          fileName: safeFileName(labels.baseName),
          // Appréciation et force du vent des notes, vent saisi de la fiche (lot 145).
          stats: shareableStats(summaryShareStats(summary, sportTreatment(sport), units, hasActiveThreshold(getSportProfile(sport)), foil, {
            rating: record?.notes?.rating ?? null, windLevel: record?.notes?.windLevel ?? null, windDeg: record?.analysis?.windDeg ?? null,
          })),
        },
      });
    } catch (err) {
      if (request.current !== id) return;
      setError(`Partage impossible : ${plainError(err, 'erreur inconnue')}`);
    }
  };

  /**
   * « Partager la trace (GPX) » (lot 207) : rangée, le GPX de « Télécharger la session » de son analyse
   * (`sessionGpxExport`) ; pas encore rangée, le GPX de l'enregistrement sous son nom.
   */
  const shareTrace = async () => {
    setError(null);
    setNote(null);
    try {
      const record = libraryFile === null ? undefined : librarySession(libraryFile)?.record;
      const { fileName: name, text } = libraryFile !== null
        ? await sessionGpxExport(libraryFile, record ? sessionFileLabel(record) : null, activity.name)
        : { fileName, text: gpx };
      setNote(await shareGpxText(name, text));
    } catch (err) {
      setError(`Partage impossible : ${plainError(err, 'erreur inconnue')}`);
    }
  };

  return (
    <>
      <MoreMenu label="Plus d'actions sur la session">
        <SessionShareEntries onShareImage={() => void open()}onShareTrace={() => void shareTrace()} />
      </MoreMenu>
      {(error || note) && (
        <span role="status" style={{ fontSize: 'var(--text-s)', color: error ? 'var(--recording)' : 'var(--muted)' }}>{error || note}</span>
      )}
      {prepared && <ShareDialog {...prepared.props} segments={prepared.segments} onClose={() => setPrepared(null)} />}
    </>
  );
}

export default SavedSessionShare;
