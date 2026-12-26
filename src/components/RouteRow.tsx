import { memo, useMemo, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { weekdayDayMonthYear } from '../core/calendar';
import { FAMILY_ACCENT, activityFamily, type Activity } from '../core/activities';
import { ELEVATION_PRESETS, usesMarkCourse } from '../core/sportProfiles';
import { formatDistance, formatDuration } from '../core/units';
import { useGoOnRoute } from '../hooks/useGoOnRoute';
import { useLearnedPace } from '../hooks/useLearnedPace';
import type { SavedRoute } from '../hooks/useRouteLibrary';
import { useRunnerProfile } from '../hooks/useRunnerProfile';
import { effectiveDistanceUnit, effectiveDurationSettings } from '../hooks/useSportSettings';
import { routeDisplayName } from '../library/routeName';
import { routeActivity, routeDistanceM, routeDurationS, routeGainM } from '../planning/routeList';
import ListRow from './ListRow';
import RoutePreviewMap from './RoutePreviewMap';
import Button from './ui/Button';

/**
 * Ligne d'un itinéraire rangé (`ListRow`, lot 282, comme les sessions) : nom,
 * activité et date de rangement, puis distance dans l'unité de son activité,
 * temps estimé en course et à vélo (niveau de Réglages) et D+ s'il y en a.
 * Celle de `RouteList` et de la rangée « Dernières activités » de la page Sport
 * (`RecentActivities`, lot 285). Liseré gauche à la couleur de la famille de
 * l'activité.
 *
 * Toucher l'itinéraire l'ouvre dans la page Itinéraires
 * (`/itineraires?itineraire=<base>`), sauf si la page fournit `onOpen`.
 * « Partir » le suit et ouvre la page Enregistrer, son activité proposée : il
 * reste à toucher « Démarrer ». Grisé pendant un enregistrement, où la trace
 * suivie ne se change pas. « Partir » et les actions de la page (« … ») sont
 * à la place de celles d'une session, sous la ligne. Avec `preview`, la
 * vignette de son tracé à droite (`RoutePreviewMap`), à la place et à la
 * taille de celle d'une session.
 */

interface RouteRowProps {
  saved: SavedRoute;
  activities: Activity[];
  onOpen?: (saved: SavedRoute) => void;
  /** Itinéraire ouvert, souligné. */
  current?: boolean;
  /** Actions au bout de la ligne (menu « … », dans la page Itinéraires). */
  actions?: (saved: SavedRoute) => ReactNode;
  /** Bouton « Partir » ; oui par défaut. */
  go?: boolean;
  /** Vignette du tracé à droite ; non par défaut. */
  preview?: boolean;
}

const routePath = (saved: SavedRoute): string => `/itineraires?itineraire=${encodeURIComponent(saved.base)}`;

/** Liseré d'un itinéraire sans activité. */
const NO_ACTIVITY_ACCENT = 'var(--faint)';

const RouteRow = memo(function RouteRow({ saved, activities, onOpen, current = false, actions, go: withGo = true, preview = false }: RouteRowProps) {
  const navigate = useNavigate();
  const riderKg = useRunnerProfile().profile.weightKg;
  const activity = routeActivity(saved, activities);
  const distance = useMemo(() => routeDistanceM(saved.record), [saved.record]);
  const gain = useMemo(() => routeGainM(saved.record, ELEVATION_PRESETS.route.minGainM), [saved.record]);
  const learnedMs = useLearnedPace(activity).speedMs;
  const duration = useMemo(() => {
    const settings = activity ? effectiveDurationSettings(activity, riderKg, learnedMs) : null;
    return activity && settings ? routeDurationS(saved.record, ELEVATION_PRESETS.route.minGainM, settings) : null;
  }, [saved.record, activity, riderKg, learnedMs]);
  const { go, canGo } = useGoOnRoute();

  const name = routeDisplayName(saved.record);
  const open = () => (onOpen ? onOpen(saved) : navigate(routePath(saved)));
  const stats = [formatDistance(distance, activity ? effectiveDistanceUnit(activity) : 'km')];
  if (duration !== null) stats.push(`≈ ${formatDuration(duration * 1000)}`);
  if (gain !== null) stats.push(`D+ ${Math.round(gain)} m`);
  return (
    <ListRow
      name={name}
      activity={activity}
      label={activity?.name ?? 'Sans activité'}
      date={weekdayDayMonthYear(new Date(saved.record.updatedAt))}
      stats={stats.join(' · ')}
      onOpen={open}
      current={current}
      accent={activity ? FAMILY_ACCENT[activityFamily(activity)] : NO_ACTIVITY_ACCENT}
      menu={actions !== undefined}
      preview={preview && (
        <RoutePreviewMap base={saved.base} record={saved.record}
          markCourse={activity !== null && usesMarkCourse(activityFamily(activity))} onOpen={open} />
      )}
      actions={(
        <>
          {withGo && (
            <Button size="s" variant="record" disabled={!canGo} onClick={() => go(saved)}
              title={canGo ? undefined : 'Un enregistrement est en cours'} aria-label={`Partir sur ${name}`}>
              Partir
            </Button>
          )}
          {actions?.(saved)}
        </>
      )} />
  );
});

export default RouteRow;
