import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { FAMILY_ACCENT, FAMILY_LABEL } from '../core/activities';
import { HOME_PATH, PROFILE_PATH, isProfileSubpage, parentPage } from '../core/parentPage';
import type { SportFamily } from '../core/sportProfiles';
import { formatClock } from '../core/units';
import { useIntervalTimer } from '../hooks/useIntervalTimer';
import { useLongPress } from '../hooks/useLongPress';
import { togglePauseRecording, useRecorderStatus, useRecordingClock, type RecorderStatus } from '../hooks/useRecorder';
import { useForgetSessionSort } from '../hooks/useSessionSort';
import { effectiveLongPressMs, useVisibility } from '../hooks/useSportSettings';
import { formatIntervalClock, phaseName } from '../recording/intervalTimer';
import { TIMER_RECORD_PATH } from '../recording/workoutLists';
import { setBackNavigator } from '../platform/backButton';
import { phoneCableAvailable } from '../platform/phoneCable';
import { isDesktopApp } from '../platform/runtime';
import { lockOrientation } from '../platform/screen';
import { IconChart, IconHeartbeat, IconPause, IconPlay, IconRoute, IconSettings, IconUser } from './icons';
import { FAMILY_ICON } from './familyIcons';
import ErrorBoundary from './ErrorBoundary';
import { HelpProvider } from './Help';
import HoldDial from './ui/HoldDial';
import ImportQuestion from './ImportQuestion';
import WatchActivityQuestion from './WatchActivityQuestion';
import IncomingFileNotice from './IncomingFileNotice';
import ComputerSyncNotice from './ComputerSyncNotice';
import { PhoneSyncTopButton, PhoneSyncWindow } from './PhoneSyncButton';

/** Fenêtre du premier lancement (lot 367), programme Windows seulement : chargée à part, le téléphone ne la lit jamais. */
const FirstRunWindow = lazy(() => import('./firstRun/FirstRunWindow'));

/**
 * Cadre de toutes les pages : navigation et bandeau d'enregistrement.
 *
 * Le Profil est la page de base (lot 238, 26/11) : Tracker s'y ouvre, le logo y mène.
 * Sur téléphone (moins de 768 px de large, ou tourné : `NARROW_QUERY`), une barre d'onglets en bas, en
 * cinq cases fixes, à la verticale à gauche sur le téléphone tourné, le bouton rond au milieu : Profil · Sport ·
 * Enregistrer · Statistiques · Réglages. Les sports et les itinéraires s'ouvrent
 * depuis l'accueil. Le bouton rond est vert au repos, rouge pendant un
 * enregistrement.
 * Sur ordinateur, toutes les destinations dans une barre en haut (l'accueil en
 * tête, les statistiques avant Réglages ; le Profil par le logo), et « Itinéraires » à côté du
 * bouton Enregistrer ; dans le programme Windows, qui n'enregistre pas, « Synchroniser » prend la place
 * d'« Enregistrer » et ouvre la fenêtre de synchronisation par-dessus la page (lot 257). Une famille cachée dans Réglages n'y est pas ; son
 * adresse s'ouvre toujours (§10, point 100). Le choix se fait en CSS (`AppShell.css`), sans lecture de la
 * taille d'écran en JavaScript. Le programme Windows est un ordinateur à toute largeur (lot 273) : barre du haut même
 * sous 768 px (coquille posée sur `<html>` par `main.tsx`), « Synchroniser » raccourci en « Synchro » quand la place
 * manque, et ni barre du bas ni bouton rond ; les familles y sortent aussi de la barre, « Sport » menant à chacune.
 *
 * Pendant un enregistrement, un bandeau rouge rappelle sur chaque page qu'il
 * tourne et ramène à la page d'enregistrement ; sa durée (`RecordingClock`)
 * et le bouton rond (`RecordButton`) suivent seuls l'horloge, pas le cadre ; pendant une séance du
 * compteur du fractionné, un second bandeau dit la phase et son temps restant. Un appui long sur le bouton du
 * milieu (2 s par défaut, réglable) met en pause ou relance, depuis n'importe
 * quelle page ; un appui court y ramène, comme au repos.
 */

interface Destination {
  to: string;
  label: string;
  Icon: ComponentType<{ size?: number }>;
  /** Couleur de l'onglet actif. */
  accent: string;
}

const HOME: Destination = { to: HOME_PATH, label: 'Sport', Icon: IconHeartbeat, accent: 'var(--ink)' };
const familyDestination = (family: SportFamily, to: string): Destination =>
  ({ to, label: FAMILY_LABEL[family], Icon: FAMILY_ICON[family], accent: FAMILY_ACCENT[family] });
const VOILE = familyDestination('voile', '/voile');
const COURSE = familyDestination('course', '/course');
const VELO = familyDestination('velo', '/velo');
const FRACTIONNE = familyDestination('fractionne', '/fractionne');
const SURF = familyDestination('surf', '/surf');
const SETTINGS: Destination = { to: '/parametres', label: 'Réglages', Icon: IconSettings, accent: 'var(--ink)' };
const FAMILY_TABS: Record<SportFamily, Destination> = { voile: VOILE, course: COURSE, velo: VELO, fractionne: FRACTIONNE, surf: SURF };
const RECORD_PATH = '/enregistrer';
const PLAN_PATH = '/itineraires';
const STATISTIQUES: Destination = { to: '/statistiques', label: 'Statistiques', Icon: IconChart, accent: 'var(--ink-2)' };
const PROFIL: Destination = { to: PROFILE_PATH, label: 'Profil', Icon: IconUser, accent: 'var(--ink-2)' };

/**
 * Bandeau du compteur sur les autres pages : phase et temps restant, un
 * toucher ramène à Enregistrer (en mode Timer pour une séance du Timer). À
 * part, pour que le rafraîchissement du compteur ne redessine que lui.
 */
function IntervalBanner() {
  const { run, state } = useIntervalTimer();
  if (!run || !state?.phase) return null;
  const paused = state.status === 'paused';
  const name = run.kind === 'timer' ? 'Timer' : 'Fractionné';
  return (
    <Link to={run.kind === 'timer' ? TIMER_RECORD_PATH : RECORD_PATH} className="shell-banner shell-banner--intervals">
      <span className="shell-banner__text">{paused ? `${name} en pause` : name} · {phaseName(state.phase)}</span>
      <span className="num">{formatIntervalClock(state.remainingMs / 1000)}</span>
    </Link>
  );
}

/**
 * Durée de l'enregistrement, seule abonnée à l'horloge : chaque position la
 * redessine, pas le cadre (bouton du haut, bandeau).
 */
function RecordingClock() {
  const { durationMs } = useRecordingClock(false);
  return <span className="num">{formatClock(durationMs)}</span>;
}

/**
 * Bouton rond du milieu de la barre du bas : sa description dit la durée, il
 * suit donc l'horloge, à part du cadre. L'appui long reste tenu par le cadre,
 * qui dessine aussi le grand cadran (`HoldDial`).
 */
function RecordButton({ status, pressingMs, handlers }: {
  status: RecorderStatus;
  pressingMs: number | null;
  handlers: ReturnType<typeof useLongPress>['handlers'];
}) {
  const { durationMs } = useRecordingClock(false);
  const navigate = useNavigate();
  const busy = status !== 'idle';
  const paused = status === 'paused';
  const clock = formatClock(durationMs);
  const canToggle = status === 'recording' || paused;
  return canToggle ? (
    // Un bouton, pas un lien : la WebView d'Android affiche l'adresse d'un lien tenu longtemps.
    <button
      type="button"
      aria-label={`Enregistrement ${paused ? 'en pause' : 'en cours'}, ${clock} ; appui long : ${paused ? 'reprendre' : 'pause'}`}
      className={`shell-record shell-record--busy${paused ? ' shell-record--paused' : ''}`}
      {...handlers}
      onClick={(e) => {
        handlers.onClick(e);
        if (!e.defaultPrevented) navigate(RECORD_PATH);
      }}>
      {paused ? <IconPlay size={24} strokeWidth={2.5} /> : <IconPause size={26} strokeWidth={3} />}
      {pressingMs !== null && (
        <svg className="shell-record__ring" viewBox="0 0 64 64" aria-hidden="true"
          style={{ '--press-ms': `${pressingMs}ms` } as React.CSSProperties}>
          <circle cx="32" cy="32" r="30" pathLength="100" />
        </svg>
      )}
    </button>
  ) : (
    <NavLink
      to={RECORD_PATH}
      aria-label={busy ? `Enregistrement en cours, ${clock}` : 'Enregistrer'}
      className={`shell-record${busy ? ' shell-record--busy' : ''}`}>
      <span className={`ui-record-dot${busy ? ' ui-record-dot--stop' : ''}`} />
    </NavLink>
  );
}

/** Cases allumées sur leur seule adresse, pas sur les pages en dessous : le Profil (la racine) et l'accueil. */
const EXACT = new Set([PROFILE_PATH, HOME_PATH]);

/** `lit` : allumée aussi sur cette page, qui n'est pas la sienne (« Profil » sur la carte des sorties). */
const tabLink = (d: Destination, lit = false) => (
  <NavLink
    key={d.to}
    to={d.to}
    end={EXACT.has(d.to)}
    className={({ isActive }) => `shell-tab${isActive || lit ? ' active' : ''}`}
    style={{ '--tab-color': d.accent } as React.CSSProperties}>
    <d.Icon size={24} />
    <span>{d.label}</span>
  </NavLink>
);

/** Une famille passe en icône seule quand la place manque (`AppShell.css`) : `data-label` dessine alors son nom au survol. */
const topLink = (d: Destination, { family = false } = {}) => (
  <NavLink
    key={d.to}
    to={d.to}
    end={EXACT.has(d.to)}
    className={({ isActive }) => `shell-toplink${family ? ' shell-toplink--family' : ''}${isActive ?' active' : ''}`}
    data-label={d.label}
    style={{ '--tab-color': d.accent } as React.CSSProperties}>
    <d.Icon size={18} />
    <span className="shell-toplink__label">{d.label}</span>
  </NavLink>
);

function AppShell() {
  const status = useRecorderStatus();
  const location = useLocation();
  const { pathname } = location;
  const navigate = useNavigate();
  useForgetSessionSort(pathname, location.search);
  // Touche retour d'Android : vers la page au-dessus, en remplaçant l'adresse (l'historique n'y sert plus).
  const locationRef = useRef(location);
  useEffect(() => { locationRef.current = location; }, [location]);
  useEffect(() => setBackNavigator(() => {
    const to = parentPage(locationRef.current.pathname, locationRef.current.search);
    if (to === null) return false;
    navigate(to, { replace: true });
    return true;
  }), [navigate]);
  const busy = status !== 'idle';
  const paused = status === 'paused';
  const canToggle = status === 'recording' || paused;
  const onLongPress = useCallback(() => void togglePauseRecording(), []);
  // « Revenir à l'accueil » d'une page en erreur : l'accueil, pas le Profil, qui peut être la page en erreur.
  const goHome = useCallback(() => navigate(HOME_PATH), [navigate]);
  const { pressingMs, handlers } = useLongPress(onLongPress, effectiveLongPressMs, canToggle);

  const { families } = useVisibility();
  // Programme Windows qui sait lire un téléphone : « Synchroniser » à la place d'« Enregistrer » dans la barre du haut.
  const [desktop] = useState(isDesktopApp);
  const [syncInTopbar] = useState(() => desktop && phoneCableAvailable());

  // Orientation figée par le cadenas d'Enregistrer : rendue libre à la fin de l'enregistrement.
  useEffect(() => {
    if (status === 'idle') lockOrientation(false);
  }, [status]);

  // Hauteur des bandeaux, sous laquelle se fixe ce qui tient à l'écran (carte d'un téléphone tourné).
  const bannersRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bannersRef.current;
    if (!el) return undefined;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty('--shell-top', `${el.offsetHeight}px`));
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--shell-top');
    };
  }, []);

  return (
    <div className="shell">
      <header className="shell-topbar">
        <Link to={PROFILE_PATH} className="shell-brand">Tracker</Link>
        <nav aria-label="Navigation principale" className="shell-toplinks">
          <div className="shell-topgroup">
            {topLink(HOME)}
            {families.map((f) => topLink(FAMILY_TABS[f], { family: true }))}
          </div>
          <div className="shell-topgroup">
            {topLink(STATISTIQUES)}
            {topLink(SETTINGS)}
          </div>
        </nav>
        <div className="shell-topactions">
          <NavLink to={PLAN_PATH} className="shell-topplan" data-label="Itinéraires">
            <IconRoute size={18} />
            <span className="shell-topplan__label">Itinéraires</span>
          </NavLink>
          {syncInTopbar ? <PhoneSyncTopButton className="shell-topsync" /> : (
            <NavLink to={RECORD_PATH} className={`shell-toprecord${busy ? ' shell-toprecord--busy' : ''}`}>
              <span className={`ui-record-dot${busy ? ' ui-record-dot--stop' : ''}`} />
              {busy ? <RecordingClock /> : 'Enregistrer'}
            </NavLink>
          )}
        </div>
      </header>

      <div className="shell-banners" ref={bannersRef}>
        {busy && pathname !== RECORD_PATH && (
          <Link to={RECORD_PATH} className="shell-banner">
            <span className="shell-banner__dot" />
            <span className="shell-banner__text">{paused ? 'Enregistrement en pause' : 'Enregistrement en cours'}</span>
            <RecordingClock />
          </Link>
        )}
        {pathname !== RECORD_PATH && <IntervalBanner />}
        <ComputerSyncNotice />
        <IncomingFileNotice />
      </div>

      <main className="shell-main">
        <HelpProvider resetKey={pathname}>
          {/* Une exception au rendu d'une page n'emporte ni la barre, ni les bandeaux, ni le bouton rond. */}
          <ErrorBoundary key={pathname} onHome={goHome}>
            {/* Pages chargées à la demande (`App.tsx`) : le temps de lire le morceau, la page est vide, barre et bandeaux restent. */}
            <Suspense fallback={<div className="ui-page" aria-busy="true" />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </HelpProvider>
      </main>

      {/* Le programme Windows n'a pas de barre du bas, même étroit : il n'enregistre pas (lot 273). */}
      {!desktop && (
        <nav aria-label="Navigation principale" className="shell-tabbar">
          {tabLink(PROFIL, isProfileSubpage(pathname))}
          {tabLink(HOME)}
          <div className="shell-tabbar__record">
            <RecordButton status={status} pressingMs={pressingMs} handlers={handlers} />
          </div>
          {tabLink(STATISTIQUES)}
          {tabLink(SETTINGS)}
        </nav>
      )}

      {pressingMs !== null && (
        // Le doigt cache l'anneau du bouton : le même remplissage, en grand, au milieu de l'écran.
        <HoldDial pressMs={pressingMs} color={paused ? 'var(--record)' : 'var(--recording)'}
          icon={paused ? <IconPlay size={56} strokeWidth={2.5} /> : <IconPause size={56} strokeWidth={3} />}
          title={paused ? 'Reprise' : 'Pause'} hint="Maintenez le bouton" />
      )}

      <ImportQuestion />
      <WatchActivityQuestion />
      {syncInTopbar && <PhoneSyncWindow />}
      {desktop && <Suspense fallback={null}><FirstRunWindow /></Suspense>}
    </div>
  );
}

export default AppShell;
