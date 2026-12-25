import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FAMILY_LABEL, type Activity } from '../core/activities';
import { libraryPath } from '../core/parentPage';
import { sportFamily, type SportFamily } from '../core/sportProfiles';
import { askToLeave } from '../hooks/leaveGuard';
import { useOpenSession } from '../hooks/useLibraryNavigation';
import { dismissIncomingNotice, librarySession, updateSessionRecord, useLibraryFields, type LibraryState } from '../hooks/useSessionLibrary';
import { useVisibility } from '../hooks/useSportSettings';
import { ActivitySheet } from './ActivitySelect';
import { IconClose } from './icons';
import Button from './ui/Button';
import WatchTakeButton from './watch/WatchTakeButton';

/**
 * Résultat d'un fichier reçu d'une autre application (« Ouvrir avec Tracker », `hooks/sessionLibrary/incoming.ts`), dans le
 * cadre de toutes les pages : la carte de la mémoire n'est pas montée partout. Pas de navigation automatique, un brouillon
 * peut être ouvert : « Voir la session » y passe par `askToLeave`, comme tout départ. Une session à classer demande son
 * activité avant l'analyse, comme dans une bibliothèque. Un itinéraire reçu (lot 194) s'ouvre de même dans la planification.
 * Les sessions de la montre branchée au PC (lot 295) s'y disent aussi, avec un lien vers chaque bibliothèque concernée,
 * et « Prendre celle de la montre » quand elle a bien plus que le téléphone (lot 341).
 */

/** Module d'une session à classer en lecture seule, qui ne peut pas garder d'activité : aucun n'est plus juste qu'un autre. */
const UNCLASSIFIED_FAMILY: SportFamily = 'course';

/** Page de planification, où s'ouvre un itinéraire reçu. */
const PLAN_PATH = '/itineraires';

type IncomingNotice = LibraryState['incomingNotices'][number];

function NoticeRow({ id, text, file, route, libraries = [], takeWatch, trouble }: IncomingNotice) {
  const openSession = useOpenSession();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { activities } = useVisibility();
  const [asking, setAsking] = useState(false);

  const see = () => {
    if (file === null) return;
    const session = librarySession(file);
    if (session?.record.sport === null && !session.readOnly) {
      setAsking(true);
      return;
    }
    askToLeave(() => {
      dismissIncomingNotice(id);
      openSession(file, UNCLASSIFIED_FAMILY);
    });
  };

  const seeRoute = () => {
    if (route === undefined) return;
    const open = () => {
      dismissIncomingNotice(id);
      navigate(`${PLAN_PATH}?itineraire=${encodeURIComponent(route)}`);
    };
    // Déjà sur la planification, on n'en part pas : la page demande elle-même avant de remplacer l'itinéraire en cours.
    if (pathname === PLAN_PATH) open();
    else askToLeave(open);
  };

  const seeLibrary = (family: SportFamily) => askToLeave(() => {
    dismissIncomingNotice(id);
    navigate(libraryPath(family));
  });

  const classifyAndOpen = (chosen: Activity) => {
    setAsking(false);
    if (file === null) return;
    askToLeave(() => {
      updateSessionRecord(file, { sport: chosen.base, activityId: chosen.id });
      dismissIncomingNotice(id);
      openSession(file, sportFamily(chosen.base));
    });
  };

  return (
    <div className={`shell-notice${trouble ? ' shell-notice--trouble' : ''}`} role="status">
      <span className="shell-notice__text">{text}</span>
      <span className="shell-notice__actions">
        {file !== null && <Button size="s" variant="primary" onClick={see}>Voir la session</Button>}
        {route !== undefined && <Button size="s" variant="primary" onClick={seeRoute}>Voir l'itinéraire</Button>}
        {takeWatch !== undefined && <WatchTakeButton span={takeWatch} />}
        {/* Sessions de la montre branchée au PC (lot 295) : un lien par bibliothèque, nommée dès qu'il y en a plusieurs. */}
        {libraries.map((family) => (
          <Button key={family} size="s" variant="primary" onClick={() => seeLibrary(family)}>
            {libraries.length > 1 ? `Voir ${FAMILY_LABEL[family]}` : 'Voir la bibliothèque'}
          </Button>
        ))}
        <Button size="s" variant="ghost" aria-label="Fermer" title="Fermer" onClick={() => dismissIncomingNotice(id)}>
          <IconClose size={16} />
        </Button>
      </span>
      {asking && (
        <ActivitySheet
          activities={activities}
          value={null}
          heading={{ title: 'Quelle activité ?', hint: "Le fichier ne la dit pas : choisissez-la avant l'analyse. Elle reste dans la fiche de la session." }}
          onChoose={classifyAndOpen}
          onClose={() => setAsking(false)} />
      )}
    </div>
  );
}

function IncomingFileNotice() {
  const { incomingNotices } = useLibraryFields('incomingNotices');
  return <>{incomingNotices.map((notice) => <NoticeRow key={notice.id} {...notice} />)}</>;
}

export default IncomingFileNotice;
