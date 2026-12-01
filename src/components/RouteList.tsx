import { useMemo, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { activityFamily, type Activity } from '../core/activities';
import { ELEVATION_PRESETS, usesMarkCourse } from '../core/sportProfiles';
import { formatDistance, formatDuration } from '../core/units';
import { useGoOnRoute } from '../hooks/useGoOnRoute';
import type { SavedRoute } from '../hooks/useRouteLibrary';
import { useRunnerProfile } from '../hooks/useRunnerProfile';
import { effectiveDistanceUnit, effectiveDurationSettings } from '../hooks/useSportSettings';
import { useThemedShade } from '../hooks/useTheme';
import { routeDisplayName } from '../library/routeName';
import { routeActivity, routeDistanceM, routeDurationS } from '../planning/routeList';
import ActivityIcon from './ActivityIcon';
import RoutePreviewMap from './RoutePreviewMap';
import Button from './ui/Button';
import './RouteList.css';

/**
 * Liste d'itinéraires rangés : nom, activité, distance dans l'unité de son
 * activité, temps estimé en course et à vélo (niveau de Réglages), date. Commune à l'accueil, aux bibliothèques Voile et Course
 * (vue « Planifiées ») et à la page Itinéraires (« Mes itinéraires »).
 *
 * Toucher un itinéraire l'ouvre dans la page Itinéraires
 * (`/itineraires?itineraire=<base>`), sauf si la page fournit `onOpen`.
 * « Partir » le suit et ouvre la page Enregistrer, son activité proposée : il
 * reste à toucher « Démarrer ». Grisé pendant un enregistrement, où la trace
 * suivie ne se change pas.
 *
 * Avec `previews` (page Itinéraires, vues « Planifiées », lot 270), chaque
 * ligne porte à droite la vignette de son tracé (`RoutePreviewMap`), à la
 * place et à la taille de celle d'une session ; « Partir » et les actions
 * passent alors sous le nom et les chiffres.
 */

interface RouteListProps {
  routes: SavedRoute[];
  activities: Activity[];
  onOpen?: (saved: SavedRoute) => void;
  /** Itinéraire ouvert, souligné. */
  currentBase?: string | null;
  /** Actions au bout de chaque ligne (Supprimer, dans la page Itinéraires). */
  actions?: (saved: SavedRoute) => ReactNode;
  /** Bouton « Partir » sur chaque ligne ; oui par défaut. */
  go?: boolean;
  /** Vignette du tracé à droite de chaque ligne ; non par défaut. */
  previews?: boolean;
}

const routePath = (saved: SavedRoute): string => `/itineraires?itineraire=${encodeURIComponent(saved.base)}`;

function RouteList({ routes, activities, onOpen, currentBase = null, actions, go: withGo = true, previews = false }: RouteListProps) {
  const navigate = useNavigate();
  const distances = useMemo(() => new Map(routes.map((s) => [s.base, routeDistanceM(s.record)])), [routes]);
  const riderKg = useRunnerProfile().profile.weightKg;
  const shown = useThemedShade();
  const durations = useMemo(() => new Map(routes.map((s) => {
    const activity = routeActivity(s, activities);
    const settings = activity ? effectiveDurationSettings(activity, riderKg) : null;
    return [s.base, activity && settings ? routeDurationS(s.record, ELEVATION_PRESETS.route.minGainM, settings) : null];
  })), [routes, activities, riderKg]);
  const { go, canGo } = useGoOnRoute();

  return (
    <ul className="route-list">
      {routes.map((saved) => {
        const activity = routeActivity(saved, activities);
        const duration = durations.get(saved.base) ?? null;
        const body = (
          <>
            <strong>{routeDisplayName(saved.record)}</strong>
            <span className="route-list__meta">
              {activity
                ? <ActivityIcon activity={activity} size={14} className="route-list__icon" style={{ color: shown(activity.color) }} />
                : <span className="route-list__dot" style={{ background: 'var(--faint)' }} />}
              <span>{activity?.name ?? 'Sans activité'}</span>
              <span className="num">
                {' · '}
                {formatDistance(distances.get(saved.base) ?? 0, activity ? effectiveDistanceUnit(activity) : 'km')}
                {duration !== null && ` · ≈ ${formatDuration(duration * 1000)}`}
                {' · '}
                {new Date(saved.record.updatedAt).toLocaleDateString('fr-FR')}
              </span>
            </span>
          </>
        );
        const open = onOpen ? (
          <button type="button" className="route-list__open" onClick={() => onOpen(saved)}>{body}</button>
        ) : (
          <Link to={routePath(saved)} className="route-list__open">{body}</Link>
        );
        const buttons = (
          <>
            {withGo && (
              <Button size="s" variant="record" disabled={!canGo} onClick={() => go(saved)}
                title={canGo ? undefined : 'Un enregistrement est en cours'} aria-label={`Partir sur ${routeDisplayName(saved.record)}`}>
                Partir
              </Button>
            )}
            {actions?.(saved)}
          </>
        );
        const itemClass = `route-list__item${currentBase === saved.base ? ' route-list__item--current' : ''}`;
        if (!previews) return <li key={saved.base} className={itemClass}>{open}{buttons}</li>;
        return (
          <li key={saved.base} className={`${itemClass} route-list__item--preview`}>
            <div className="route-list__side">
              {open}
              <div className="route-list__buttons">{buttons}</div>
            </div>
            <RoutePreviewMap base={saved.base} record={saved.record}
              markCourse={activity !== null && usesMarkCourse(activityFamily(activity))}
              onOpen={() => (onOpen ? onOpen(saved) : navigate(routePath(saved)))} />
          </li>
        );
      })}
    </ul>
  );
}

export default RouteList;
