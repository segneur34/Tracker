import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import ActivityChart from '../components/ActivityChart';
import TrimpChart from '../components/TrimpChart';
import { useTrimpOf } from '../hooks/useTrimpOf';
import ActivityArt from '../components/activityArt';
import MemoryStatus from '../components/MemoryStatus';
import OutingsMapTile from '../components/OutingsMapTile';
import { OpeningPrompts } from '../components/ProfilePrompt';
import PageBackdrop from '../components/PageBackdrop';
import { AvatarPicker, ProfileAvatar } from '../components/ProfileAvatar';
import ProfileRoot, { RootSlot } from '../components/ProfileRoot';
import SportLevelLine from '../components/SportLevelLine';
import WelcomeBanner from '../components/WelcomeBanner';
import { IconChevronRight, IconPin } from '../components/icons';
import SegmentedControl from '../components/ui/SegmentedControl';
import { activityFamily, type Activity } from '../core/activities';
import { clamp, plural } from '../core/basics';
import { referenceRowHeights, standingPlotHeight } from '../core/rootPath';
import { STORAGE_KEYS } from '../core/storageKeys';
import { activityIcon } from '../core/activityIcons';
import { DISTANCE_UNIT_SYMBOL, formatDuration, toDisplayDistance } from '../core/units';
import { libraryPath, recentSpotPath } from '../core/parentPage';
import { useFavoriteBackdrop } from '../hooks/useFavoriteBackdrop';
import { SCREEN_BREAKPOINTS, useMediaQuery, useViewportHeight } from '../hooks/useNarrowScreen';
import { useOpenSections } from '../hooks/useOpenSections';
import { useProfileMap } from '../hooks/useProfileMap';
import { useProfileRoot } from '../hooks/useProfileRoot';
import { useSportLevel } from '../hooks/useSportLevel';
import { runnerAvatar, runnerName, trimpFor } from '../library/athleteProfile';
import { useRunnerProfile } from '../hooks/useRunnerProfile';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { useStoredRecord } from '../hooks/useStoredRecord';
import { useAppliedTheme, useThemedShade } from '../hooks/useTheme';
import { useNow } from '../hooks/useNow';
import { effectiveDistanceUnit, effectiveHrOffset, useVisibility } from '../hooks/useSportSettings';
import { useVisibleStatSessions } from '../hooks/useVisibleStatSessions';
import { CHART_PERIODS, type ChartRange } from '../library/activityChart';
import { activityShares, favoriteSpot, preferredActivity } from '../library/profile';
import { inBounds, isStatsPeriod, statsPeriodBounds, statsTotals } from '../library/stats';
import { OTHERS_COLOR } from '../components/chartStyle';
import './ProfilePage.css';

/**
 * Profil : une période en un coup d'œil (`library/profile.ts`), sur la
 * maquette du 22/10 et un fond de courbes de niveau. En tête, une bande
 * (`WelcomeBanner`, lot 277) : image d'en-tête, logo et version, la photo ronde
 * (un dessin d'activité ou une image importée, choisis en la touchant ; sans
 * choix, le dessin du sport préféré de toutes les sessions) et « Bienvenue » au pseudo. Puis
 * la ligne « Niveau » (note de niveau sportif, lot 230, hors période), puis
 * la période, qui règle toute la page : semaine, 30 jours, 6 mois, année (les
 * bornes du graphe d'activités et des statistiques) ou depuis le début ; choix
 * retenu sur l'appareil. Puis, dans une seule bande : nombre d'activités (et
 * leur temps), kilomètres parcourus, D+, sport préféré (l'activité qui a le
 * plus de temps, avec son dessin) ; la répartition du temps par activité en
 * anneau (le total au centre ; « Autres » se déplie dans le détail), la charge
 * (TRIMP), et le graphe d'activités de la même période. Tout en bas, la tuile
 * qui ouvre la carte des sorties (`OutingsMapTile`), sur toute la largeur.
 * Sur ordinateur (lot 356), la page prend toute la largeur : les cartes deux
 * par deux, trois par trois sur un écran très large (`ProfilePage.css`, en CSS
 * seul), et les graphes suivent la hauteur de l'écran. Une fois la vraie carte
 * calculée (élément 381, `useProfileMap`), la tuile la montre, debout contre le
 * bord gauche si la fenêtre est assez large, les autres cadres à sa droite.
 * Mêmes sessions que les statistiques : ni celles d'une activité ou d'une
 * famille cachée, ni celles à classer. Distance en km quelle que soit l'unité
 * des activités : une somme de toutes les familles ne tient qu'en une unité.
 */

/** Espaces insécables, sauf après « Depuis » : sur un téléphone étroit, seul ce libellé passe sur deux lignes. */
const PROFILE_PERIODS: { id: ChartRange; label: string }[] = [...CHART_PERIODS, { id: 'tout' as const, label: 'Depuis le début' }]
  .map((p) => ({ ...p, label: p.label.replace(/ /g, '\u00a0').replace('Depuis\u00a0', 'Depuis ') }));

/** Période retenue sur l'appareil ; l'année au départ. */
interface ProfileView {
  periode: string;
}
const VIEW_NAMESPACE = STORAGE_KEYS.profil;
const VIEW_KEY = 'affichage';
const VIEW_DEFAULTS: ProfileView = { periode: 'annee' };

/** Détail par activité sous l'anneau : replié au départ, état retenu sur l'appareil. */
const DETAIL_DEFAULT = { detail: false };

/** Cadres que la racine entoure (`ProfileRoot`), dans l'ordre de la page : la ligne « Niveau » en tête, toujours rendue. */
const ROOT_CARDS = ['.profile-level', '.profile-periods', '.profile-figures', '.profile-split', '.actchart', '.actchart ~ .actchart'];

/**
 * Hauteur des barres des deux graphes sur ordinateur, en pixels : `min` jusqu'à une fenêtre de `fromH` de haut, puis la
 * moitié de la hauteur en plus, `max` au plus ; de `step` en `step`, pour ne pas tout redessiner à chaque pixel.
 */
const PLOT_ON_DESKTOP = { min: 80, max: 320, fromH: 820, share: 0.5, step: 10 } as const;
const desktopPlotHeight = (viewportH: number): number => {
  const { min, max, fromH, share, step } = PLOT_ON_DESKTOP;
  return clamp(min + Math.floor(((viewportH - fromH) * share) / step) * step, min, max);
};

/** Au-delà, les plus petites parts se regroupent en « Autres » : un anneau ne se lit plus. */
const MAX_SLICES = 6;
const OTHERS_KEY = '__autres';

/** Anneau : rayon médian et épaisseur, en unités du dessin (200 de côté). */
const RING_R = 78;
const RING_W = 26;
const RING_GAP = 2;

interface Slice {
  key: string;
  label: string;
  color: string;
  durationS: number;
  share: number;
  /** `null` : « Autres ». */
  activity: Activity | null;
}

const hoursText = (s: number): string => formatDuration(s * 1000);

const percentText = (share: number): string =>
  share > 0 && share < 0.01 ? '< 1 %' : `${Math.round(share * 100)} %`;

/** Pastille, nom, temps et part d'une ligne du détail. */
const LegendContent = ({ slice: s }: { slice: Slice }) => (
  <>
    <span className="profile-legend__dot" style={{ background: s.color }} />
    <span className="profile-legend__name">{s.label}</span>
    <span className="profile-legend__time num">{hoursText(s.durationS)}</span>
    <span className="profile-legend__share num">{percentText(s.share)}</span>
  </>
);

function ProfilePage() {
  const navigate = useNavigate();
  const { status, sessions, scanning, error } = useLibraryFields('status', 'sessions', 'scanning', 'error');
  // Comme sur l'accueil : dossier à choisir, à rouvrir, ou erreur de la mémoire (la carte compacte la montre).
  const memoryNeedsAction = status === 'unavailable' || status === 'needs-permission' || error !== null;
  const backdrop = useFavoriteBackdrop();
  const { activities } = useVisibility();
  /** Le nom ou pseudo de Réglages, au salut de la bande. */
  const { profile, setAvatar } = useRunnerProfile();
  const name = runnerName(profile);
  const avatar = runnerAvatar(profile);
  /** Choix de la photo ouvert sous l'en-tête : non retenu. */
  const [picking, setPicking] = useState(false);
  const nowMs = useNow();
  const { value: view, update: rememberView } = useStoredRecord<ProfileView>(VIEW_NAMESPACE, VIEW_KEY, VIEW_DEFAULTS);
  const period: ChartRange = isStatsPeriod(view.periode) ? view.periode : 'annee';
  const [active, setActive] = useState<string | null>(null);
  /** Activités regroupées dans « Autres », dépliées sous sa ligne : non retenu. */
  const [othersOpen, setOthersOpen] = useState(false);
  const { open, toggle } = useOpenSections('profil', DETAIL_DEFAULT);

  // Sessions classées et visibles, avec les activités de base qu'elles emploient (nom et couleur).
  const { all, activityById } = useVisibleStatSessions();

  // Racine : toutes les sessions, quelle que soit la période ; son détail s'ouvre sous le carré, non retenu.
  const root = useProfileRoot(all, profile, nowMs);
  // Note de niveau : fenêtres fixes, toutes les sessions, quelle que soit la période.
  const level = useSportLevel(all, activityById, profile, nowMs);
  const [rootOpen, setRootOpen] = useState(false);
  const closeRoot = useCallback(() => setRootOpen(false), []);

  const inPeriod = useMemo(() => {
    const bounds = statsPeriodBounds(period, nowMs);
    return all.filter((s) => inBounds(s.startMs, bounds));
  }, [all, period, nowMs]);
  const totals = useMemo(() => statsTotals(inPeriod), [inPeriod]);
  const activityOrder = useMemo(() => activities.map((a) => a.id), [activities]);
  // Charge (TRIMP, lot 301) : graphe à part, entre la répartition du temps et le graphe d'activités ; rien sans FC max connue.
  const trimpOf = useTrimpOf(activityById);
  const trimpBase = useMemo(() => trimpFor(profile, null, effectiveHrOffset), [profile]);

  // Ordinateur (lot 356) : hauteur des graphes, et rangées de référence de la racine ; `undefined` ailleurs, rien ne change.
  const desktop = useMediaQuery(SCREEN_BREAKPOINTS.desktop);
  const ultraWide = useMediaQuery(SCREEN_BREAKPOINTS.desktopUltraWide);
  const viewportH = useViewportHeight(desktop);
  // Vraie carte des activités (élément 381) ; en économe, le bouton bas sans image.
  const { eco } = useAppliedTheme();
  const profileMap = useProfileMap();
  const map = eco ? null : profileMap;
  const wideEnough = useMediaQuery(SCREEN_BREAKPOINTS.profileMapStanding);
  const standing = map !== null && wideEnough;
  const columns = ultraWide ? 3 : 2;
  const plotH = viewportH === null ? undefined : standing ? standingPlotHeight(viewportH, columns) : desktopPlotHeight(viewportH);
  const hasCharge = Boolean(trimpOf && trimpBase);
  const referenceHeights = useMemo(
    () => (plotH === undefined ? undefined : referenceRowHeights(columns, hasCharge, plotH)),
    [plotH, columns, hasCharge],
  );

  const shown = useThemedShade();
  const { slices, others } = useMemo((): { slices: Slice[]; others: Slice[] } => {
    const shares = activityShares(inPeriod, activityOrder).filter((s) => s.totals.durationS > 0);
    const ofShare = (s: (typeof shares)[number]): Slice => {
      const a = activityById.get(s.activityId) ?? null;
      return { key: s.activityId, label: a?.name ?? s.activityId, color: a ? shown(a.color) : OTHERS_COLOR, durationS: s.totals.durationS, share: s.share, activity: a };
    };
    if (shares.length <= MAX_SLICES) return { slices: shares.map(ofShare), others: [] };
    const rest = shares.slice(MAX_SLICES - 1);
    return {
      slices: [
        ...shares.slice(0, MAX_SLICES - 1).map(ofShare),
        {
          key: OTHERS_KEY, label: `Autres (${rest.length})`, color: OTHERS_COLOR, activity: null,
          durationS: rest.reduce((n, s) => n + s.totals.durationS, 0), share: rest.reduce((n, s) => n + s.share, 0),
        },
      ],
      others: rest.map(ofShare),
    };
  }, [inPeriod, activityOrder, activityById, shown]);
  const choice = profile.favoriteActivityId;
  const favoriteId = useMemo(() => preferredActivity(choice, inPeriod, activityOrder), [choice, inPeriod, activityOrder]);
  const favorite = favoriteId ? activityById.get(favoriteId) ?? null : null;
  // Spot préféré de la période (lot 251) : médaillon au croisement des quatre cases ; aucun sans lieu.
  const spot = useMemo(() => favoriteSpot(inPeriod), [inPeriod]);
  // Photo par défaut : le sport préféré de toutes les sessions, qui ne change pas avec la période.
  const overallFavoriteId = useMemo(() => preferredActivity(choice, all, activityOrder), [choice, all, activityOrder]);
  const overallFavorite = overallFavoriteId ? activityById.get(overallFavoriteId) ?? null : null;
  // Trait des cadres (lot 291) : la couleur du sport préféré montré dans la case, éclaircie la nuit (`shown`) ; gris sans sport.
  const frameStyle = useMemo(
    () => (favorite ? ({ '--profile-frame': shown(favorite.color) } as CSSProperties) : undefined),
    [favorite, shown],
  );
  const openLibrary = (a: Activity) => navigate(libraryPath(activityFamily(a), a.id));

  /** Toucher une part l'éclaire ; « Autres » ouvre aussi le détail et y déplie ses activités. */
  const pickSlice = (key: string) => {
    if (key === OTHERS_KEY && active !== key) {
      if (!open.detail) toggle('detail');
      setOthersOpen(true);
    }
    setActive(active === key ? null : key);
  };

  // Distance dans l'unité de l'activité la plus pratiquée de la période (sinon de toutes), le kilomètre à défaut.
  const practised = favorite ?? overallFavorite;
  const distanceUnit = practised ? effectiveDistanceUnit(practised) : 'km';
  const km = toDisplayDistance(totals.distanceM, distanceUnit);
  const hasElevation = totals.elevationSessions > 0;
  const activeSlice = slices.find((s) => s.key === active) ?? null;

  // Anneau : chaque part est un arc du même cercle, en trait épais, à partir du haut, dans le sens des aiguilles.
  const circumference = 2 * Math.PI * RING_R;
  const arcs = slices.map((s, i) => {
    const len = s.share * circumference;
    const gap = slices.length > 1 ? Math.min(RING_GAP, len / 2) : 0;
    const before = slices.slice(0, i).reduce((n, p) => n + p.share, 0) * circumference;
    return { slice: s, dash: `${Math.max(0, len - gap)} ${circumference}`, offset: -before };
  });

  return (
    <div className={`ui-page ui-page--backdrop profile${standing ? ' profile--map' : ''}`} style={frameStyle}>
      <PageBackdrop variant={backdrop} />
      <WelcomeBanner name={name}
        before={(
          <button type="button" className="profile-head__avatar" aria-label="Changer la photo de profil" aria-expanded={picking}
            onClick={() => setPicking(!picking)}>
            <ProfileAvatar avatar={avatar}
              fallback={overallFavorite ? { icon: activityIcon(overallFavorite), color: shown(overallFavorite.color) } : null} />
          </button>
        )}
        after={<RootSlot growth={root.growth} open={rootOpen} onToggle={() => setRootOpen(!rootOpen)} />} />
      {picking && <AvatarPicker avatar={avatar} onPick={setAvatar} onClose={() => setPicking(false)} />}

      <SportLevelLine level={level} loading={status === 'opening'} />

      <SegmentedControl fit className="profile-periods" label="Période" items={PROFILE_PERIODS.map((p) => ({ key: p.id, label: p.label }))}
        value={period} onChange={(key) => rememberView({ periode: key })} />

      {/* Messages et cartes à lire ou à fermer, dessinés au-dessus de la racine (`ProfilePage.css`) ; vide, le bloc
          disparaît. Sous la ligne « Niveau » et les périodes, jamais au-dessus : le premier cadre que la racine
          entoure ne bouge pas. */}
      <div className="profile-notices">
        <MemoryStatus compact />
        {/* Page d'ouverture (lot 238) : autorisations et pop-up du profil, comme sur l'accueil. */}
        <OpeningPrompts memoryNeedsAction={memoryNeedsAction} memoryReady={status === 'ready'} />
      </div>

      {status === 'opening' ? (
        <p className="ui-hint">Lecture de la mémoire…</p>
      ) : (
        <>
          {scanning && <p className="ui-hint">Fiches en cours de calcul ({scanning.done} / {scanning.total}) : chiffres provisoires.</p>}

          <section className={`profile-figures${hasElevation ? '' : ' profile-figures--three'}${spot ? ' profile-figures--spot' : ''}`}
            aria-label="Totaux de la période">
            <div className="profile-figure">
              <span className="ui-eyebrow">Activités</span>
              <span className="profile-figure__value num">{totals.sessions.toLocaleString('fr-FR')}</span>
              <span className="profile-figure__caption">{totals.sessions > 0 ? `en ${hoursText(totals.durationS)}` : 'aucune session'}</span>
            </div>
            <div className="profile-figure">
              <span className="ui-eyebrow">Distance</span>
              <span className="profile-figure__value num">
                {km.toLocaleString('fr-FR', { maximumFractionDigits: km < 100 ? 1 : 0 })}<small>{DISTANCE_UNIT_SYMBOL[distanceUnit]}</small>
              </span>
              <span className="profile-figure__caption">parcourus</span>
            </div>
            {hasElevation && (
              <div className="profile-figure">
                <span className="ui-eyebrow">Dénivelé</span>
                <span className="profile-figure__value num">
                  {Math.round(totals.elevationGainM).toLocaleString('fr-FR')}<small>m</small>
                </span>
                <span className="profile-figure__caption">
                  D+{totals.elevationSessions < totals.sessions ? `, sur ${plural(totals.elevationSessions, 'session')}` : ''}
                </span>
              </div>
            )}
            {favorite ? (
              <button type="button" className="profile-figure profile-figure--link" onClick={() => openLibrary(favorite)}
                title={`${favorite.name} : voir ses sessions`}>
                <span className="ui-eyebrow">Sport préféré</span>
                <span className="profile-figure__value">
                  <ActivityArt icon={activityIcon(favorite)} className="profile-figure__art" style={{ color: shown(favorite.color) }} />
                </span>
                <span className="profile-figure__caption profile-figure__name">{favorite.name}</span>
              </button>
            ) : (
              <div className="profile-figure">
                <span className="ui-eyebrow">Sport préféré</span>
                <span className="profile-figure__value">—</span>
                <span className="profile-figure__caption">aucune session</span>
              </div>
            )}
            {spot && (
              <button type="button" className="profile-spot" style={{ '--spot-color': `var(--${spot.family})` } as CSSProperties}
                aria-label={`Voir les sessions à ${spot.name}`} title="Spot préféré"
                onClick={() => navigate(recentSpotPath(spot.name, period))}>
                <IconPin size={16} className="profile-spot__pin" />
                <span className="profile-spot__name">{spot.name}</span>
                <span className="profile-spot__count num">{plural(spot.sessions, 'session')}</span>
              </button>
            )}
          </section>

          {slices.length > 0 && (
            <section className="profile-split ui-card-col" aria-label="Répartition par activité">
              <h2 className="profile-card__title">Répartition du temps</h2>
              <div className="profile-split__body">
                <div className="profile-donut">
                  <svg viewBox="0 0 200 200" role="img" aria-label="Part de chaque activité dans le temps de la période">
                    <g transform="rotate(-90 100 100)" onMouseLeave={() => setActive(null)}>
                      {arcs.map(({ slice, dash, offset: o }) => (
                        <circle key={slice.key} cx="100" cy="100" r={RING_R} fill="none" stroke={slice.color} strokeWidth={RING_W}
                          strokeDasharray={dash} strokeDashoffset={o}
                          opacity={active === null || active === slice.key ? 1 : 0.35}
                          onMouseEnter={() => setActive(slice.key)} onClick={() => pickSlice(slice.key)} />
                      ))}
                    </g>
                  </svg>
                  <div className="profile-donut__center">
                    <span className="profile-donut__label">{activeSlice ? activeSlice.label : 'Total'}</span>
                    <span className="profile-donut__value num">{hoursText(activeSlice ? activeSlice.durationS : totals.durationS)}</span>
                    {activeSlice && <span className="profile-donut__label num">{percentText(activeSlice.share)}</span>}
                  </div>
                </div>
                <div className="profile-split__detail">
                  <button type="button" className="profile-fold" aria-expanded={open.detail} onClick={() => toggle('detail')}>
                    <span className="profile-fold__label">Par activité</span>
                    <span className="profile-fold__meta num">{slices.length} activité{slices.length > 1 ? 's' : ''}</span>
                    <IconChevronRight size={16} className="profile-fold__chevron" style={{ transform: `rotate(${open.detail ? -90 : 90}deg)` }} />
                  </button>
                  {open.detail && (
                    <ul className="profile-legend">
                      {slices.flatMap((s) => {
                        const row = (
                          <li key={s.key} onMouseEnter={() => setActive(s.key)} onMouseLeave={() => setActive(null)}
                            className={active === s.key ? 'is-active' : undefined}>
                            {s.activity ? (
                              <button type="button" className="profile-legend__row" onClick={() => openLibrary(s.activity!)}>
                                <LegendContent slice={s} />
                              </button>
                            ) : (
                              <button type="button" className="profile-legend__row" aria-expanded={othersOpen}
                                onClick={() => setOthersOpen(!othersOpen)}>
                                <LegendContent slice={s} />
                                <IconChevronRight size={14} className="profile-fold__chevron" style={{ transform: `rotate(${othersOpen ? -90 : 90}deg)` }} />
                              </button>
                            )}
                          </li>
                        );
                        if (s.key !== OTHERS_KEY || !othersOpen) return [row];
                        // Sous « Autres », ses activités en retrait ; leur survol éclaire sa part de l'anneau.
                        return [row, ...others.map((o) => (
                          <li key={o.key} className={`profile-legend__sub${active === OTHERS_KEY ? ' is-active' : ''}`}
                            onMouseEnter={() => setActive(OTHERS_KEY)} onMouseLeave={() => setActive(null)}>
                            {o.activity ? (
                              <button type="button" className="profile-legend__row" onClick={() => openLibrary(o.activity!)}>
                                <LegendContent slice={o} />
                              </button>
                            ) : (
                              <div className="profile-legend__row"><LegendContent slice={o} /></div>
                            )}
                          </li>
                        ))];
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          )}
        </>
      )}

      {sessions.length > 0 && trimpOf && trimpBase && (
        <TrimpChart key={`trimp-${period}`} sessions={all} trimpOf={trimpOf} basis={trimpBase} period={period} nowMs={nowMs}
          activityById={activityById} activityOrder={activityOrder} helpKey="profil:charge" card plotH={plotH} />
      )}
      {sessions.length > 0 && <ActivityChart key={period} period={period} nowMs={nowMs} plotH={plotH} />}
      {/* En dernier, sous tout le reste (27/12), ou debout à gauche sur ordinateur ; la racine ne l'entoure pas (`ROOT_CARDS`). */}
      <OutingsMapTile map={map} shape={standing ? 'debout' : 'couchee'} />
      <ProfileRoot growth={root.growth} goalMin={root.goalMin} cardSelectors={ROOT_CARDS} referenceHeights={referenceHeights}
        ready={status === 'ready' && !scanning} open={rootOpen} onClose={closeRoot} />
    </div>
  );
}

export default ProfilePage;
