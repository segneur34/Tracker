import { useMemo, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { weekdayDayMonthYear } from '../core/calendar';
import { FAMILY_ACCENT, activityFamily, type Activity } from '../core/activities';
import { ELEVATION_PRESETS, usesMarkCourse } from '../core/sportProfiles';
import { formatDistance, formatDuration } from '../core/units';
import { useGoOnRoute } from '../hooks/useGoOnRoute';
import type { SavedRoute } from '../hooks/useRouteLibrary';
import { useRunnerProfile } from '../hooks/useRunnerProfile';
import { effectiveDistanceUnit, effectiveDurationSettings } from '../hooks/useSportSettings';
import { routeDisplayName } from '../library/routeName';
import { routeActivity, routeDistanceM, routeDurationS, routeGainM } from '../planning/routeList';
import ListRow from './ListRow';
import RoutePreviewMap from './RoutePreviewMap';
import Button from './ui/Button';
import './RouteList.css';

/**
 * Liste d'itinéraires rangés, en lignes de la bibliothèque (`ListRow`, lot
 * 282, comme les sessions) : nom, activité et date de rangement, puis
 * distance dans l'unité de son activité, temps estimé en course et à vélo
 * (niveau de Réglages) et D+ s'il y en a. Commune aux bibliothèques (vue
 * « Planifiées »), à la page Itinéraires et à l'onglet « mes itinéraires » de
 * la planification. Liseré gauche à la couleur de la famille de l'activité.
 *
 * Toucher un itinéraire l'ouvre dans la page Itinéraires
 * (`/itineraires?itineraire=<base>`), sauf si la page fournit `onOpen`.
 * « Partir » le suit et ouvre la page Enregistrer, son activité proposée : il
 * reste à toucher « Démarrer ». Grisé pendant un enregistrement, où la trace
 * suivie ne se change pas. « Partir » et les actions de la page (« … ») sont
 * à la place de celles d'une session, sous la ligne.
 *
 * Avec `previews` (page Itinéraires, vues « Planifiées », lot 270), chaque
 * ligne porte à droite la vignette de son tracé (`RoutePreviewMap`), à la
 * place et à la taille de celle d'une session.
 */

interface RouteListProps {
  routes: SavedRoute[];
  activities: Activity[];
  onOpen?: (saved: SavedRoute) => void;
  /** Itinéraire ouvert, souligné. */
  currentBase?: string | null;
  /** Actions au bout de chaque ligne (menu « … », dans la page Itinéraires). */
  actions?: (saved: SavedRoute) => ReactNode;
  /** Bouton « Partir » sur chaque ligne ; oui par défaut. */
  go?: boolean;
  /** Vignette du tracé à droite de chaque ligne ; non par défaut. */
  previews?: boolean;
}

const routePath = (saved: SavedRoute): string => `/itineraires?itineraire=${encodeURIComponent(saved.base)}`;

/** Liseré d'un itinéraire sans activité. */
const NO_ACTIVITY_ACCENT = 'var(--faint)';

function RouteList({ routes, activities, onOpen, currentBase = null, actions, go: withGo = true, previews = false }: RouteListProps) {
  const navigate = useNavigate();
  const distances = useMemo(() => new Map(routes.map((s) => [s.base, routeDistanceM(s.record)])), [routes]);
  const gains = useMemo(() => new Map(routes.map((s) => [s.base, routeGainM(s.record, ELEVATION_PRESETS.route.minGainM)])), [routes]);
  const riderKg = useRunnerProfile().profile.weightKg;
  const durations = useMemo(() => new Map(routes.map((s) => {
    const activity = routeActivity(s, activities);
    const settings = activity ? effectiveDurationSettings(activity, riderKg) : null;
    return [s.base, activity && settings ? routeDurationS(s.record, ELEVATION_PRESETS.route.minGainM, settings) : null];
  })), [routes, activities, riderKg]);
  const { go, canGo } = useGoOnRoute();

  return (
    <ul className="lib-list">
      {routes.map((saved) => {
        const activity = routeActivity(saved, activities);
        const duration = durations.get(saved.base) ?? null;
        const gain = gains.get(saved.base) ?? null;
        const name = routeDisplayName(saved.record);
        const open = () => (onOpen ? onOpen(saved) : navigate(routePath(saved)));
        const stats = [formatDistance(distances.get(saved.base) ?? 0, activity ? effectiveDistanceUnit(activity) : 'km')];
        if (duration !== null) stats.push(`≈ ${formatDuration(duration * 1000)}`);
        if (gain !== null) stats.push(`D+ ${Math.round(gain)} m`);
        return (
          <ListRow
            key={saved.base}
            name={name}
            activity={activity}
            label={activity?.name ?? 'Sans activité'}
            date={weekdayDayMonthYear(new Date(saved.record.updatedAt))}
            stats={stats.join(' · ')}
            onOpen={open}
            current={currentBase === saved.base}
            accent={activity ? FAMILY_ACCENT[activityFamily(activity)] : NO_ACTIVITY_ACCENT}
            menu={actions !== undefined}
            preview={previews && (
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
      })}
    </ul>
  );
}

export default RouteList;
