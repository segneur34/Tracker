import type { CSSProperties, ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import '../pages/analysisMobile.css';
import { FAMILY_ACCENT } from '../core/activities';
import type { ShareLegend, ShareStat } from '../core/shareImage';
import { shareableStats } from '../core/shareImage';
import type { SportFamily } from '../core/sportProfiles';
import { analysisBackPath, isFromMap, isFromRecent, isFromSelection, isTraceless, spotFilterOf } from '../core/parentPage';
import { selectionOf, selectionTitle } from '../library/outingSelection';
import { OUTINGS_MAP_TITLE, TRACELESS_TITLE } from '../library/outingsView';
import { RECENT_ACTIVITIES_TITLE } from '../library/recentActivities';
import { useScrollToTopOnMount } from '../hooks/useRetainedScroll';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import { useThemedShade } from '../hooks/useTheme';
import type { useSessionDraft } from '../hooks/useSessionDraft';
import type { WatchCompareView } from '../hooks/useWatchCompare';
import AnalysisMap, { ANALYSIS_MAP_ANCHOR, type AnalysisMapProps } from './AnalysisMap';
import CollapsibleSectionTabs from './CollapsibleSectionTabs';
import type { SectionDefinition } from './SectionTabs';
import SessionNameEditor from './SessionNameEditor';
import SessionSaveBar from './SessionSaveBar';
import type { TrackSegment } from './TrackSegmentsLayer';
import MotionLeftNotice from './MotionLeftNotice';
import { usePanelPacking } from './panelPacking';
import { hasField } from './fieldFamilies';
import PageField from './PageField';
import RecordingInterruptedNotice from './RecordingInterruptedNotice';
import PageHeader from './ui/PageHeader';
import WatchGapBand from './watch/WatchGapBand';
import WatchLegend from './watch/WatchLegend';
import WatchSwitch from './watch/WatchSwitch';
import type { WatchUnits } from './watch/watchTexts';

/** Carte de la page : les props d'`AnalysisMap` (l'ancre est posée ici), et le plan de sa rangée (la voile garde `zIndex: 0`). */
type ShellMap = Omit<AnalysisMapProps, 'anchorId'> & { rowZIndex?: number };

/** Barre d'onglets et panneaux, construits par le module seulement quand la session a ses chiffres. */
interface ShellTabs<K extends string> {
  sections: ReadonlyArray<SectionDefinition<K> & { primary?: true }>;
  open: Record<K, boolean>;
  onToggle: (key: K) => void;
  /** « tout fermer » : chaque onglet fermé, « général » compris. */
  onCloseAll: () => void;
  /** « tout ouvrir » : « avancé » déplié, tous les onglets montrés ouverts. */
  onOpenAll: () => void;
  advanced: { open: boolean; toggle: () => void };
  accent?: string;
  panels: ReactNode;
}

interface AnalysisShellProps<K extends string> {
  /** Titre de la page (« Analyse voile »…). */
  title: ReactNode;
  /** Famille : retour à sa bibliothèque, famille de l'image de partage. */
  family: SportFamily;
  /** Libellé du retour et du lien de la phrase « Aucune session ouverte ». */
  backLabel: string;
  /** Fichier de la session, nommé sous le titre ; `null` sans session. */
  file: string | null;
  /** Image de partage : trace colorée et chiffres de « général » ; sans chiffres, pas de partage. */
  share: { segments: ReadonlyArray<TrackSegment>; legend?: ShareLegend | null; stats: readonly ShareStat[] };
  /** Erreur de la session (introuvable, illisible), sous le titre. */
  error: string | null;
  /** Brouillon de la session : sa barre ; `null` pour ne pas la poser. */
  draft: ReturnType<typeof useSessionDraft> | null;
  /** Erreur de lecture du GPX, sous la barre du brouillon. */
  loadError?: string | null;
  /** Alertes propres au module, sous l'erreur de lecture. */
  alerts?: ReactNode;
  /** Aucune session demandée : la phrase qui renvoie à la bibliothèque. */
  empty: boolean;
  /** Session demandée pas encore lue : « Lecture de la session… », à la place de la phrase d'`empty`. */
  reading?: boolean;
  /** Rangée de la carte ; absente pour une session sans trace. */
  map?: ShellMap;
  tabs: ShellTabs<K> | null;
  /**
   * Interrupteur « Montre » (`useWatchCompare`), et les unités de ses phrases ; sans lui, la page n'en porte rien.
   * `phoneDistanceM` : distance de la session, si « général » n'a pas de tuile « Distance » (`WatchGapBand`).
   */
  watch?: { view: WatchCompareView | null; units: WatchUnits; phoneDistanceM?: number | null };
  /** Couleur de fiche de l'activité de la session : trait des cadres de la page (lot 243) ; à défaut, celle de la famille. */
  frameColor?: string;
}

/** Rangée de la carte : un appel de fonction, pas un composant, pour ne rien ajouter à l'arbre de la page. */
const mapRow = ({ rowZIndex, ...props }: ShellMap, saveBar: ReactNode) => (
  <div className="an-map-row ui-mt-10" style={rowZIndex === undefined ? undefined : { zIndex: rowZIndex }}>
    <AnalysisMap {...props} saveBar={saveBar} anchorId={ANALYSIS_MAP_ANCHOR} />
  </div>
);

/**
 * Carte avec l'interrupteur « Montre » : caché tant qu'un réglage est posé sur elle (vent, vagues) ; son cadrage passe
 * après celui d'une surbrillance ; allumé, la légende dit les deux appareils à la place de la couleur de la trace.
 */
const withWatch = (map: ShellMap, view: WatchCompareView): ShellMap => ({
  ...map,
  overlay: map.overlay ? map.overlay : <WatchSwitch view={view} />,
  focus: map.focus ?? view.focus,
  legend: view.result ? <WatchLegend /> : map.legend,
});

/**
 * Mise en page commune des analyses (`docs/MISE_EN_PAGE.md`) : feuille de
 * l'en-tête, barre du brouillon, alertes, phrase « Aucune session ouverte »
 * ou « Lecture de la session… », rangée de la carte, puis colonne des onglets et de leurs panneaux. Rendu
 * seul, sans état : les modules gardent leurs hooks. Chaque emplacement a sa
 * place fixe, pour que la carte ne soit jamais remontée ; les classes `an-*`
 * sont celles d'`analysisMobile.css`.
 */
function AnalysisShell<K extends string>({
  title, family, backLabel, file, share, error, draft, loadError, alerts, empty, reading = false, map, tabs, watch, frameColor,
}: AnalysisShellProps<K>) {
  const watchView = watch?.view ?? null;
  // Le filtre d'activité de la bibliothèque d'où l'on vient (lot 158) est rendu au retour ; ouverte depuis les activités
  // récentes, la carte des sorties ou une de ses sélections, le retour y ramène (lots 285b, 345 et 378).
  const { search } = useLocation();
  const back = analysisBackPath(family, search);
  const backName = isFromMap(search) ? OUTINGS_MAP_TITLE
    : isFromSelection(search) ? selectionTitle(selectionOf(search)?.kind)
    : !isFromRecent(search) ? backLabel
    : isTraceless(search) ? TRACELESS_TITLE
    : spotFilterOf(search)?.name ?? RECENT_ACTIVITIES_TITLE;
  useScrollToTopOnMount();
  // Panneaux tassés par colonne sur ordinateur (lot 245) : un panneau court ne laisse plus de vide sous lui.
  const panelsRef = usePanelPacking();
  // Carte agrandie en plein écran : la barre du brouillon passe dans la carte (une seule barre à l'écran). En
  // disposition large la vue agrandie est masquée : la barre reste alors dans la page.
  const narrow = useNarrowScreen();
  const saveBarInMap = map?.expanded === true && narrow;
  // Cadres de la page au trait de 2 px, à la couleur de l'activité vue du thème (lot 243) ; carte, barre d'onglets et
  // en-tête gardent le leur. Fond en image derrière la voile et la course à pied (lots 243 et 261) ; vélo, surf et fractionné
  // n'en ont pas.
  const themed = useThemedShade();
  const field = hasField(family);
  return (
    <div className={field ? 'an-page ui-p-20 has-field' : 'an-page ui-p-20'}
      style={{ '--frame-line': frameColor ? themed(frameColor) : FAMILY_ACCENT[family], '--frame-width': 'var(--frame-width-sport)' } as CSSProperties}>
      {field && <PageField family={family} />}
      <div className="an-sheet">
        <div className="an-sheet__head">
          <PageHeader title={title} subtitle={file ? (
            <SessionNameEditor file={file} discard={{ backTo: back, onGone: () => draft?.cancel() }}
              share={share.stats.length > 0 ? { family, segments: share.segments, legend: share.legend ?? null, stats: shareableStats(share.stats) } : undefined} />
          ) : undefined} back={{ to: back, label: backName }} />
          {error && <div className="ui-alert ui-alert--warning ui-mt-10">{error}</div>}
        </div>
      </div>

      {draft && !saveBarInMap && <SessionSaveBar draft={draft} />}

      {loadError && (
        <div className="ui-alert ui-alert--danger ui-mb-10 ui-max-520">
          {loadError}
        </div>
      )}

      {/* Capture des capteurs illisible à l'arrêt (lot 212) : le message et « Réessayer », pour cette session seulement. */}
      {file && <MotionLeftNotice file={file} />}
      {/* Session coupée par le téléphone puis rangée d'office (lot 232) : l'heure où sa trace s'arrête. */}
      {file && <RecordingInterruptedNotice file={file} />}

      {alerts}

      {empty && (
        <p className="ui-muted">
          Aucune session ouverte : choisissez-en une dans <Link to={back}>{backName}</Link>.
        </p>
      )}

      {reading && (
        <p role="status" aria-live="polite" className="ui-muted">
          Lecture de la session…
        </p>
      )}

      {map && mapRow(watchView ? withWatch(map, watchView) : map, saveBarInMap && draft ? <SessionSaveBar draft={draft} /> : undefined)}

      {map && watch && watchView?.on && <WatchGapBand view={watchView} units={watch.units} phoneDistanceM={watch.phoneDistanceM} />}

      {tabs && (
        <div className="an-carte-col" style={map ? undefined : { marginTop: '10px' }}>
          <CollapsibleSectionTabs sections={tabs.sections} open={tabs.open} onToggle={tabs.onToggle} onCloseAll={tabs.onCloseAll} onOpenAll={tabs.onOpenAll}
            advancedOpen={tabs.advanced.open} onToggleAdvanced={tabs.advanced.toggle} accent={tabs.accent} />
          <div ref={panelsRef} className="an-carte-panels">
            {tabs.panels}
          </div>
        </div>
      )}
    </div>
  );
}

export default AnalysisShell;
