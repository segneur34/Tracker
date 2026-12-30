import { FAMILY_ACCENT } from '../core/activities';
import { plainError } from '../platform/errorText';
import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ReferenceArea } from 'recharts';
import './analysisMobile.css';
import Swatch from '../components/ui/Swatch';
import SessionActivityField from '../components/SessionActivityField';
import SessionSettingsHeader from '../components/SessionSettingsHeader';
import CardioTab from '../components/CardioTab';
import NotesTab from '../components/NotesTab';
import EmptyTabPanel from '../components/EmptyTabPanel';
import GeneralStats from '../components/GeneralStats';
import { CardioCurve } from '../components/HeartRatePanel';
import { HelpText } from '../components/Help';
import { zoneLabel } from '../components/heartRateColors';
import { markReferenceLines } from '../components/markReferenceLines';
import { PanelHeading, SessionDate } from '../components/PanelTitle';
import ResizablePanel from '../components/ResizablePanel';
import { SessionMarksList } from '../components/SessionMarks';
import { gearFieldsFor } from '../components/gearFields';
import { ANALYSIS_PANEL_STYLE } from '../components/styles';
import StatTile from '../components/ui/StatTile';
import { MUSCU_TABS, tabAnchorId, tabDefaults } from '../core/analysisTabs';
import { parseGpx } from '../core/gpxParser';
import { countsInTotals, isTestSport } from '../core/sportProfiles';
import { nightHrResults } from '../core/nightHeartRate';
import NightHrPanel from '../components/NightHrPanel';
import { NIGHT_HR_TEST } from '../recording/nightHrTest';
import { heartRatePointsFrom, type HeartRateSessionPoint } from '../core/heartRateSession';
import { markMinutes } from '../core/sessionMarks';
import { analyzeHeartRateSession, type SessionPhase } from '../land/heartRateSession';
import type { ShareStat } from '../core/shareImage';
import { formatDuration } from '../core/units';
import { useAnalysisSession } from '../hooks/useAnalysisSession';
import { useAnalysisTabs } from '../hooks/useAnalysisTabs';
import { zoomHint } from '../components/zoomHint';
import { useTimeChartAxis } from '../hooks/useTimeChartAxis';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import { useAnalysisHeart } from '../hooks/useAnalysisHeart';
import { useLibrarySession } from '../hooks/useSessionLibrary';
import { useSessionMarks } from '../hooks/useSessionMarks';
import { useSportSettings } from '../hooks/useSportSettings';
import type { IntervalSeries } from '../recording/intervalTimer';
import { SPEED_COLOR } from '../components/chartStyle';
import AnalysisShell from '../components/AnalysisShell';
import { shareExtraStats } from '../library/shareStats';
import { shownHeartOrigin } from '../library/watchHeart';

/**
 * Analyse d'une session sans trace (muscu, lot I du 25/10) : la page
 * d'analyse de l'Entraînement sans la rangée de la carte
 * (`docs/MISE_EN_PAGE.md`), montée par `/fractionne/analyse` quand le calcul
 * de la session est sans position (`App.tsx`). « Général » : durée, FC
 * moyenne et max, répétitions faites, temps par zone, et la courbe de FC avec
 * les phases du compteur posées dessus (`record.intervals`) et les repères du
 * bouton « Note » ; « cardio » : le panneau commun, sans carte ; « matériel et
 * notes » ; « réglages » : l'activité, vers une autre activité sans trace
 * seulement. Une séance partie sans la ceinture (lot 210) n'a que des points à
 * l'heure : « général » garde durée, hors pauses, répétitions et notes, sans
 * FC, courbe ni aide, et « cardio » n'est pas proposé. Une nuit du test « FC de
 * nuit » (lot 213, le seul calcul de test sans position) y passe aussi : onglet
 * « test » (`NightHrPanel`), « général » sans répétitions, « cardio » sans
 * charge ni FC max à retenir (hors des cumuls, `countsInTotals`).
 */

const FAMILY = 'fractionne' as const;
const PAGE = { title: 'Analyse muscu', backLabel: 'Entraînement', accent: FAMILY_ACCENT.fractionne, storageId: 'muscu' } as const;
const MUSCU_SECTION_DEFAULTS = tabDefaults(MUSCU_TABS);
const NO_INTERVALS: IntervalSeries[] = [];
const NO_POINTS: HeartRateSessionPoint[] = [];

/** Phases du compteur sur la courbe : couleurs de données, en dur, et leur nom dans la clé. */
const PHASE_STYLE: Record<SessionPhase['kind'], { color: string; opacity: number; label: string }> = {
  travail: { color: '#ef6c00', opacity: 0.18, label: 'travail' },
  repos: { color: SPEED_COLOR, opacity: 0.12, label: 'récupération' },
  libre: { color: '#757575', opacity: 0.1, label: 'bloc libre' },
};

/** Session lue : son fichier, et ses points à l'heure (sans position). */
interface LoadedSession {
  file: string;
  points: HeartRateSessionPoint[];
}

function MuscuModule() {
  const panelId = (name: string) => `${PAGE.storageId}.${name}`;
  const { activity, setActivity, profile, hrOffsetBpm, gearLabels, gearGroups } = useSportSettings(FAMILY);
  const narrow = useNarrowScreen();

  const [loaded, setLoaded] = useState<LoadedSession | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Lecture du GPX de la session : ses points à l'heure, sans position. */
  const load = useCallback((content: string, file: string) => {
    try {
      setLoaded({ file, points: heartRatePointsFrom(parseGpx(content).timedPoints) });
      setLoadError(null);
    } catch (err) {
      setLoaded(null);
      setLoadError(plainError(err, 'Lecture du GPX impossible.'));
    }
  }, []);
  // Session de l'adresse : son activité devient celle du module ; son brouillon, écrit dans sa fiche par « Enregistrer la session ».
  // Activité : vers une autre activité sans trace seulement (la session n'a pas de positions).
  const {
    requested, shownFile, error: sessionError, draft, allActivities, changeActivity: changeSessionActivity,
  } = useAnalysisSession({ family: FAMILY, activity, setActivity, load, loadedFile: loaded?.file ?? null });
  const points = shownFile ? loaded!.points : NO_POINTS;
  const record = useLibrarySession(shownFile)?.record;
  const intervals = record?.intervals ?? NO_INTERVALS;
  const sessionKey = shownFile;

  const { runner, retainSessionHrMax, heart, hrZones: zones } = useAnalysisHeart(points, profile.heartRate, hrOffsetBpm, shownHeartOrigin(false, record));
  // Nuit du test « FC de nuit » : ses chiffres, avec la FC repos de Pratiquant pour l'écart.
  const isNight = isTestSport(profile.id);
  const night = useMemo(
    () => (isNight ? nightHrResults(points, NIGHT_HR_TEST, { restingBpm: runner.hrRest }) : null),
    [isNight, points, runner.hrRest]
  );
  const analysis = useMemo(
    () => analyzeHeartRateSession(points, intervals, profile.heartRate, zones?.bounds ?? null),
    [points, intervals, profile.heartRate, zones]
  );

  // Onglets : ceux de l'activité ; « cardio » seulement avec assez de FC, « test » aux seuls calculs de test (FC de nuit,
  // lot 213). Le point survolé s'efface à chaque session.
  const { open, toggle, toggleOf, closeAll, openAll, advanced, shown } = useAnalysisTabs({
    tabs: MUSCU_TABS, defaults: MUSCU_SECTION_DEFAULTS, activity, sessionKey,
  });
  const sections = useMemo(
    () => shown((s) => (s.key !== 'cardio' || heart.present) && (s.key !== 'test' || isTestSport(profile.id))),
    [shown, heart.present, profile.id]
  );

  // Repères du bouton « Note » : liste de « Général », traits sur la courbe ; « Voir » met le trait en violet.
  const noDistances = useMemo(() => points.map(() => 0), [points]);
  const marks = useSessionMarks(draft, points, noDistances);
  const [shownMark, setShownMark] = useState<number | null>(null);

  // Courbe de FC, en minutes depuis le départ.
  const t0 = points[0]?.timeMs ?? 0;
  const { minutes, zoom, cardioZoom } = useTimeChartAxis(points, sessionKey);
  const smoothed = analysis?.smoothed;
  const phaseKinds = useMemo(() => [...new Set(analysis?.phases.map((p) => p.kind) ?? [])], [analysis]);

  const rating = draft.edits.notes.rating;
  // Séance sans FC (partie sans la ceinture, lot 210) : ni lignes de FC, ni courbe, ni zones, ni aide.
  const withHeartRate = analysis?.stats != null;
  /** Chiffres de « général », repris par l'image de partage (mêmes clés que `summaryShareStats`). */
  const generalStats: ShareStat[] = useMemo(() => {
    if (!analysis) return [];
    const { stats } = analysis;
    return [
      { key: 'totalTime', label: 'Durée', value: formatDuration(analysis.endMs - analysis.startMs) },
      { key: 'activeTime', label: 'Hors pauses', value: formatDuration(analysis.durationS * 1000) },
      ...(stats ? [
        { key: 'heartRate', label: 'FC moyenne', value: `${Math.round(stats.avgBpm)} bpm` },
        { key: 'heartRateMax', label: 'FC max', value: `${stats.maxBpm} bpm` },
      ] : []),
      // Pas de répétitions dans une nuit.
      ...(isNight ? [] : [{ key: 'reps', label: 'Répétitions', value: analysis.reps > 0 ? String(analysis.reps) : '—' }]),
      // Appréciation (05/11), comme le résumé d'une fiche.
      ...shareExtraStats('muscu', { rating }),
    ];
  }, [analysis, rating, isNight]);

  return (
    <AnalysisShell title={isNight ? `Analyse ${profile.label}` : PAGE.title} family={FAMILY} backLabel={PAGE.backLabel} file={shownFile} frameColor={activity.color}
      share={{ segments: [], stats: generalStats }} error={sessionError ?? loadError} draft={draft} empty={requested === null}
      alerts={shownFile && !analysis && (
        <div className="ui-alert ui-alert--warning ui-max-520">Le fichier n'a pas assez de points horodatés.</div>
      )}
      // Pas de carte : les onglets en tête, leurs panneaux deux par ligne sur ordinateur (`docs/MISE_EN_PAGE.md`).
      tabs={analysis ? {
        sections, open, onToggle: toggle, onCloseAll: closeAll, onOpenAll: openAll, advanced, accent: PAGE.accent, panels: (
          <>
            {open.general && (
              <ResizablePanel id={panelId('general')} anchorId={tabAnchorId('general')} style={ANALYSIS_PANEL_STYLE}>
                <PanelHeading label="Général" extra={<SessionDate track={points} />} open={open.general} onToggle={toggleOf('general')}
                  helpKey={withHeartRate ? 'muscu:general' : undefined} />
                {withHeartRate && (
                  <HelpText helpKey="muscu:general" note>
                    FC lissée sur {profile.heartRate.smoothS} s ; un trou de plus de {profile.heartRate.gapS} s (capteur retiré, pause) n'est ni compté ni tracé.
                    {!isNight && ' Bandes de couleur : les phases du compteur.'} Traits numérotés : les notes posées pendant la séance.
                    {narrow ? ` ${zoomHint(true, 'la courbe')}` : " Tirez une zone sur la courbe pour zoomer, double-clic pour zoomer autour d'un point."}
                  </HelpText>
                )}
                <GeneralStats stats={generalStats} />
                {zones && analysis.zoneTimes && (
                  <div className="an-sheet__stats an-sheet__stats--always ui-mt-6" aria-label="Temps par zone">
                    {analysis.zoneTimes.map((s, zone) => (s > 0 ? (
                      <StatTile key={zone} label={zoneLabel(zone)} value={formatDuration(s * 1000)} />
                    ) : null))}
                  </div>
                )}
                {withHeartRate && smoothed && minutes.length > 1 && (
                  <div className="ui-mt-10">
                    <CardioCurve minutes={minutes} smoothed={smoothed} zoom={zoom} zones={zones?.bounds ?? null} thresholds={zones ? { s1: zones.s1, s2: zones.s2 } : null}
                      style={{ width: '100%', height: '220px' }}>
                      {analysis.phases.map((phase) => (
                        <ReferenceArea key={`${phase.kind}-${phase.startMs}`} yAxisId="hr" x1={(phase.startMs - t0) / 60_000} x2={(phase.endMs - t0) / 60_000}
                          fill={PHASE_STYLE[phase.kind].color} fillOpacity={PHASE_STYLE[phase.kind].opacity} stroke="none" ifOverflow="hidden" />
                      ))}
                      {markReferenceLines(marks.located, (m) => markMinutes(m.mark, t0), shownMark, 'hr')}
                    </CardioCurve>
                    {phaseKinds.length > 0 && (
                      <div className="an-muscu-legend">
                        {phaseKinds.map((kind) => (
                          <span key={kind} className="ui-inline-row-4 ui-center">
                            <Swatch color={PHASE_STYLE[kind].color} opacity={0.6} />
                            {PHASE_STYLE[kind].label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {withHeartRate && intervals.length === 0 && !isNight && (
                  <p className="ui-muted ui-text-xs ui-mt-8-only">Séance faite sans le compteur : pas de phases à poser sur la courbe.</p>
                )}
                {withHeartRate && !zones && (
                  <p className="ui-muted ui-text-xs ui-mt-8-only">
                    Pour le temps par zone, saisir la FC max ou l'année de naissance dans <Link to="/parametres">Réglages</Link>, bloc « Pratiquant ».
                  </p>
                )}
                <SessionMarksList view={marks} distanceUnit="km" withDistance={false} shownMs={shownMark} accent={PAGE.accent}
                  onShow={withHeartRate ? setShownMark : undefined} />
              </ResizablePanel>
            )}

            {open.test && isNight && (night ? (
              <ResizablePanel id={panelId('test')} anchorId={tabAnchorId('test')} style={ANALYSIS_PANEL_STYLE}>
                <NightHrPanel results={night} protocol={NIGHT_HR_TEST} restingBpm={runner.hrRest} minutes={minutes} sessionKey={sessionKey}
                  open={open.test} onToggle={toggleOf('test')} />
              </ResizablePanel>
            ) : (
              <EmptyTabPanel id={panelId('test.vide')} anchorId={tabAnchorId('test')} label={`Test ${NIGHT_HR_TEST.label}`} open={open.test} onToggle={toggleOf('test')}>
                Aucune mesure de FC lisible dans cette nuit : le capteur n'a rien transmis, ou était mal posé.
              </EmptyTabPanel>
            ))}

            {open.cardio && (heart.present ? (
              <CardioTab id={panelId('cardio')} anchorId={tabAnchorId('cardio')} track={points} minutes={minutes} heart={heart} params={profile.heartRate} hrEnergy={profile.hrEnergy} zones={zones} runner={runner}
                onRetainHrMax={retainSessionHrMax}
                zoom={cardioZoom} mapless inTotals={countsInTotals(profile.id)} open={open.cardio} onToggle={toggleOf('cardio')} />
            ) : (
              <EmptyTabPanel id={panelId('cardio.vide')} anchorId={tabAnchorId('cardio')} label="Cardio" open={open.cardio} onToggle={toggleOf('cardio')}>
                Pas assez de FC dans cette session pour l'onglet cardio.
              </EmptyTabPanel>
            ))}

            {open.notes && (
              <NotesTab id={panelId('notes')} anchorId={tabAnchorId('notes')} draft={draft} family={FAMILY} conditions="libre"
                gearFields={gearFieldsFor(gearLabels, ['ex. charges, machine', 'ex. modèle, taille'])} gearGroups={gearGroups} activityId={activity.id}
                open={open.notes} onToggle={toggleOf('notes')} />
            )}

            {open.reglages && (
              <ResizablePanel id={panelId('reglages')} anchorId={tabAnchorId('reglages')} style={ANALYSIS_PANEL_STYLE}>
                <SessionSettingsHeader helpKey="muscu:reglages" open={open.reglages} onToggle={toggleOf('reglages')}>
                  Une session sans GPS ne change que pour une autre activité sans trace : elle n'a pas de positions pour une analyse à pied, à vélo ou en voile.
                </SessionSettingsHeader>
                <SessionActivityField activities={allActivities} activity={activity} withPositions={false} families={[FAMILY]}
                  onChange={(next) => changeSessionActivity(shownFile, next)} />
              </ResizablePanel>
            )}
          </>
        ),
      } : null} />
  );
}

export default MuscuModule;
