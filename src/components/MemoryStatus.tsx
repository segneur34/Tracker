import { useEffect, useState } from 'react';
import {
  canChooseMemoryFolder,
  canImportSessions,
  chooseFolder,
  dismissLibraryMessage,
  reconnectFolder,
  switchToBrowserMemory,
  useLibraryFields,
} from '../hooks/useSessionLibrary';
import { usePlaceSearch } from '../hooks/usePlaceSearch';
import { READ_ONLY_MEMORY_MESSAGE, browserMemoryIsGuaranteed, desktopMemoryPlace } from '../platform/memoryFolder';
import { isDesktopApp, isNativeApp } from '../platform/runtime';
import ImportButtons from './ImportButtons';
import PanelTitle from './PanelTitle';
import PhoneSyncButton from './PhoneSyncButton';
import ResumeInstallButton from './firstRun/ResumeInstallButton';
import SafetyCopyFolderSetting from './SafetyCopyFolderSetting';
import RefreshLibraryButton from './RefreshLibraryButton';
import ResetZone from './ResetZone';
import SettingsFiles, { SettingsOfferBanner } from './SettingsFiles';
import { HelpText, HelpToggle } from './Help';
import { useInSettings } from './helpContext';
import Button from './ui/Button';
import Card from './ui/Card';
import { plural } from '../core/basics';
import { IN_ONEDRIVE_TEXT } from '../library/firstRun';
import { MAX_LISTED_FILE_BYTES } from '../library/reconcile';

/**
 * État de la mémoire : où elle est, combien de sessions, ce qu'il faut faire
 * si elle est inaccessible. En tête des bibliothèques en version `compact`,
 * qui ne montre rien quand tout va bien (le nombre de sessions et
 * l'emplacement sont dans leur menu « … »), seulement ce qui demande
 * attention : mémoire fermée, lecture en cours, sessions en attente,
 * doublons, GPX illisibles, messages et fichier de réglages proposé. Dans
 * Réglages en version détaillée (changer de dossier, fichiers de réglages
 * par appareil par `SettingsFiles`, mode d'emploi du copier-coller). Avec `collapse`, la carte se replie par son titre et ne
 * garde, fermée, que sa ligne d'état et ses alertes, dont la proposition d'un
 * nouveau fichier de réglages (`SettingsOfferBanner`). Dans Réglages, les
 * explications passent sous des « ? » (`Help.tsx`) ; ailleurs, elles restent à découvert.
 *
 * Dans Réglages, « Mettre à jour » (`RefreshLibraryButton`) et « Ajouter les
 * sessions d'un dossier » (`ImportButtons`) suivent la ligne d'état, carte
 * repliée comprise ; dans les bibliothèques, ils sont dans le menu « … ».
 *
 * Dans le programme Windows, la même carte dit le dossier du disque : proposé au
 * premier lancement (« Utiliser ce dossier », « Choisir un autre dossier »),
 * introuvable (« Réessayer »), dans OneDrive, refusé parce que rien ne s'y écrit (un dossier conseillé dans l'alerte, lot
 * 366) ; jamais la mémoire du navigateur. Dans Réglages, il y ajoute
 * « Synchroniser avec le téléphone » (`PhoneSyncButton`), qui met l'ordinateur et le téléphone branché par câble à
 * jour l'un de l'autre en un clic, dans sa fenêtre (une question seulement si une perte est possible), « Reprendre
 * l'installation » tant que celle du premier lancement n'est pas finie (`ResumeInstallButton`, lot 367), et le dossier
 * des copies de sécurité (`SafetyCopyFolderSetting`, lot 242-3). Partout dans Réglages, la case « Chercher le lieu
 * des sessions » (`PlaceSearchSetting`, lot 246). La corbeille a sa section à elle, juste après
 * (`TrashZone`, lot 268). Au bas de la carte détaillée, repliée, la remise à zéro (`ResetZone`, lot 252).
 */


const mutedStyle = { margin: 0, color: 'var(--muted)', fontSize: 'var(--text-s)', lineHeight: 1.5 } as const;
const rowStyle = { display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' } as const;

function MemoryStatus({
  detailed = false, compact = false, collapse,
}: {
  detailed?: boolean;
  /** Bibliothèques : rien quand tout va bien. */
  compact?: boolean;
  collapse?: { open: boolean; onToggle: () => void };
}) {
  const library = useLibraryFields(
    'status', 'folderKind', 'folderLabel', 'memoryReadOnly', 'reason', 'sessions', 'scanning', 'pendingCount', 'duplicates', 'otherTracks', 'unreadable', 'tooLarge', 'message', 'error', 'advisedFolder'
  );
  const { status, folderKind, folderLabel } = library;
  const canChoose = canChooseMemoryFolder();
  const native = isNativeApp();
  /** Programme Windows : dossier du disque, proposé au premier lancement, jamais la mémoire du navigateur. */
  const desktop = isDesktopApp();
  /** État du dossier du programme Windows, posé avant chaque changement d'état de la mémoire. */
  const place = desktopMemoryPlace();
  /** Dossier conseillé par le refus affiché : son bouton est dans l'alerte. */
  const advised = library.error !== null ? library.advisedFolder : null;
  /** Dossier proposé, tu tant qu'un autre est conseillé : un seul « Utiliser ce dossier » à la fois. */
  const proposal = place?.state === 'none' && advised === null ? place.proposal : null;
  /** Dans Réglages : explications sous des « ? ». */
  const inSettings = useInSettings();
  /** Le navigateur a-t-il promis de garder sa mémoire ? Seul le refus se dit (Réglages, mémoire du navigateur). */
  const [guaranteed, setGuaranteed] = useState(true);
  useEffect(() => {
    if (status !== 'ready' || folderKind !== 'browser') return;
    let alive = true;
    void browserMemoryIsGuaranteed().then((ok) => { if (alive) setGuaranteed(ok); });
    return () => { alive = false; };
  }, [status, folderKind]);

  const headline = (() => {
    switch (status) {
      case 'opening':
        return 'Ouverture de la mémoire…';
      case 'ready':
        return `${plural(library.sessions.length, 'session')} · ${folderLabel ?? 'mémoire'}`;
      case 'needs-permission':
        if (place?.state === 'missing') {
          return `Le dossier ${place.path} est introuvable : déplacé, renommé ou sur un disque débranché. Rien n'est recréé à sa place.`;
        }
        if (place?.state === 'unreadable') {
          return place.path === null
            ? `Le réglage du programme qui retient le dossier mémoire ne se lit pas : ${place.detail}`
            : `Le dossier ${place.path} ne se lit pas : ${place.detail}`;
        }
        // Dossier `Tracker` disparu du dossier choisi : l'autorisation n'est pas en cause.
        if (library.reason !== null) return library.reason;
        return native
          ? `Android a retiré l'accès au ${folderLabel ?? 'dossier choisi'}.`
          : `Le ${folderLabel ?? 'dossier choisi'} attend votre autorisation.`;
      default:
        return library.reason ?? 'Aucune mémoire accessible.';
    }
  })();

  /** Ligne d'état ; dans Réglages, « Mettre à jour » et l'import d'un dossier dessous. */
  const statusLine = (
    <>
      <p style={{ margin: 0, fontSize: 'var(--text-m)', fontWeight: 600 }}>{headline}</p>
      {status === 'ready' && library.memoryReadOnly && <p style={mutedStyle}>{READ_ONLY_MEMORY_MESSAGE}</p>}
      {detailed && (canImportSessions(library) || (status === 'ready' && library.memoryReadOnly)) && (
        <div style={rowStyle}>
          <RefreshLibraryButton />
          <ImportButtons gpx={false} />
          <PhoneSyncButton />
        </div>
      )}
      {detailed && desktop && <ResumeInstallButton />}
    </>
  );

  const alert = (library.message || library.error) && (
    <div className={`ui-alert ui-alert--closable ${library.error ? 'ui-alert--danger' : 'ui-alert--success'}`}>
      {advised === null ? <span>{library.error ?? library.message}</span> : (
        <div className="ui-stack-2">
          <span>{library.error}</span>
          <div style={rowStyle}>
            <Button variant="primary" onClick={() => void chooseFolder('advised')}>Utiliser ce dossier</Button>
          </div>
        </div>
      )}
      <Button variant="ghost" onClick={dismissLibraryMessage}>Fermer</Button>
    </div>
  );

  // Seule la lecture des GPX sans fiche demande attention ; les résumés refaits ont leur ligne dans la liste.
  const creating = library.scanning && library.scanning.creating.done < library.scanning.creating.total
    ? library.scanning.creating : null;
  const attention = status !== 'ready' || library.memoryReadOnly || creating !== null || library.pendingCount > 0
    || library.duplicates.length > 0 || library.otherTracks.length > 0 || library.unreadable.length > 0 || library.tooLarge.length > 0;
  if (compact && !attention) {
    return (
      <>
        <SettingsOfferBanner />
        {alert}
      </>
    );
  }

  const heading = collapse
    ? <PanelTitle label="Mémoire" open={collapse.open} onToggle={collapse.onToggle}
      extra={collapse.open ? <HelpToggle helpKey="memoire" label="Mémoire" size="s" /> : undefined} />
    : detailed ? 'Mémoire' : undefined;

  if (collapse && !collapse.open) {
    return (
      <Card heading={heading}>
        <div className="ui-stack-3">
          {statusLine}
          <SettingsOfferBanner />
          {alert}
        </div>
      </Card>
    );
  }

  return (
    <Card heading={heading}>
      <div className="ui-stack-3">
        <HelpText helpKey="memoire">
          Le dossier garde chaque session (sa trace GPX et sa fiche) et un fichier de réglages par appareil. Pour
          sauvegarder ou changer d'appareil, copiez le dossier Tracker entier : sur le téléphone, Stockage interne ›
          Documents › Tracker.
        </HelpText>
        {statusLine}

        {creating && (
          <p style={mutedStyle}>
            Lecture des traces sans fiche : {creating.done} / {creating.total}
          </p>
        )}

        {library.pendingCount > 0 && (
          <p style={mutedStyle}>
            {plural(library.pendingCount, 'session enregistrée')} en attente d'un dossier mémoire, gardée
            {library.pendingCount > 1 ? 's' : ''} dans le dossier privé de l'application.
          </p>
        )}

        {status === 'unavailable' && native && (
          <>
            {inSettings ? (
              <>
                <p style={mutedStyle}>
                  Choisissez où garder vos sessions.
                  <HelpToggle helpKey="memoire:choisir" label="Choisir le dossier" />
                </p>
                <HelpText helpKey="memoire:choisir">
                  Dans le sélecteur : Documents, « Utiliser ce dossier », puis « Autoriser ». Tracker y crée son dossier.
                </HelpText>
              </>
            ) : <p style={mutedStyle}>
              Tracker garde vos sessions dans un dossier du téléphone, que vous pouvez copier sur le PC pour les
              sauvegarder ou les retrouver. Dans le sélecteur qui va s'ouvrir : Documents, « Utiliser ce dossier »,
              puis « Autoriser ». Tracker y crée son dossier.
            </p>}
            <div style={rowStyle}>
              <Button variant="primary" onClick={() => void chooseFolder()}>Choisir le dossier</Button>
            </div>
          </>
        )}

        {status === 'unavailable' && desktop && (
          <>
            <p style={mutedStyle}>
              Tracker garde vos sessions dans un dossier de ce PC, que vous pouvez copier pour les sauvegarder ou les
              passer au téléphone. Rien n'y est écrit avant « Utiliser ce dossier ».
            </p>
            {proposal && <p style={mutedStyle}>Dossier proposé : {proposal.chemin}</p>}
            {proposal?.documentsOneDrive && (
              <p style={mutedStyle}>
                Vos Documents sont dans OneDrive, qui peut gêner l'enregistrement des fichiers : le dossier proposé est
                hors de OneDrive.
              </p>
            )}
            {proposal?.oneDrive && <p style={mutedStyle}>{IN_ONEDRIVE_TEXT}</p>}
            <div style={rowStyle}>
              {proposal && <Button variant="primary" onClick={() => void chooseFolder('proposed')}>Utiliser ce dossier</Button>}
              <Button variant={proposal ? 'secondary' : 'primary'} onClick={() => void chooseFolder('documents')}>
                Choisir un autre dossier
              </Button>
            </div>
          </>
        )}

        {status === 'needs-permission' && desktop && (
          <div style={rowStyle}>
            <Button variant="primary" onClick={() => void reconnectFolder()}>Réessayer</Button>
            {/* Réglage du programme illisible : aucun dossier ne peut être retenu tant qu'il ne se lit pas. */}
            {!(place?.state === 'unreadable' && place.path === null) && (
              <Button onClick={() => void chooseFolder('documents')}>Choisir un autre dossier</Button>
            )}
          </div>
        )}

        {status === 'needs-permission' && !desktop && (
          <div style={rowStyle}>
            {/* Navigateur, dossier `Tracker` disparu (`reason`) : redonner l'autorisation n'y changerait rien, il faut choisir. */}
            {!native && library.reason !== null
              ? <Button variant="primary" onClick={() => void chooseFolder()}>Choisir un dossier</Button>
              : (
                <Button variant="primary" onClick={() => void reconnectFolder()}>
                  {native ? 'Choisir à nouveau le dossier' : 'Reconnecter le dossier'}
                </Button>
              )}
            {detailed && !native && <Button onClick={() => void switchToBrowserMemory()}>Revenir à la mémoire du navigateur</Button>}
          </div>
        )}

        {status === 'ready' && folderKind === 'browser' && !compact && inSettings && (
          <>
            <p style={mutedStyle}>
              Emplacement : la mémoire de ce navigateur.
              <HelpToggle helpKey="memoire:emplacement" label="Emplacement" />
            </p>
            <HelpText helpKey="memoire:emplacement">
              {canChoose
                ? "Invisible dans l'explorateur de fichiers. Choisissez un dossier (conseil : Documents › Tracker) pour sauvegarder les sessions ou les passer au téléphone."
                : "Invisible dans l'explorateur de fichiers. Pour un dossier du PC, ouvrez Tracker dans Chrome ou Edge."}
            </HelpText>
            {!guaranteed && (
              <p style={mutedStyle}>
                Ce navigateur ne garantit pas de garder cette mémoire : il peut la vider s'il manque de place.
                {canChoose
                  ? " Choisissez un dossier pour que vos sessions restent à l'abri."
                  : " Pour les garder à l'abri, ouvrez Tracker dans Chrome ou Edge et choisissez un dossier."}
              </p>
            )}
            {canChoose && (
              <div style={rowStyle}>
                <Button variant="primary" onClick={() => void chooseFolder()}>Choisir un dossier</Button>
              </div>
            )}
          </>
        )}

        {status === 'ready' && folderKind === 'browser' && !compact && !inSettings && (
          <>
            <p style={mutedStyle}>
              {detailed ? 'Emplacement : la mémoire interne de ce navigateur. ' : ''}
              Les sessions sont gardées dans ce navigateur : aucun dossier sur le PC, l'explorateur de fichiers ne
              les voit pas.
              {canChoose
                ? ' Choisissez un dossier pour les sauvegarder, les copier ou les passer au téléphone : elles y seront recopiées. Conseil : créez-le dans Documents, sous le nom Tracker, dans la fenêtre qui va s\'ouvrir.'
                : ' Pour les garder dans un dossier du PC, ouvrez Tracker dans Chrome ou Edge.'}
            </p>
            {canChoose && (
              <div style={rowStyle}>
                <Button variant="primary" onClick={() => void chooseFolder()}>Choisir un dossier</Button>
              </div>
            )}
          </>
        )}

        {detailed && status === 'ready' && folderKind === 'picked' && (
          <>
            <p style={mutedStyle}>
              Emplacement : {folderLabel}, sur ce PC.
              <HelpToggle helpKey="memoire:emplacement" label="Emplacement" />
            </p>
            <HelpText helpKey="memoire:emplacement">
              Le navigateur ne donne que le nom du dossier : son chemin s'affiche dans la fenêtre de « Voir ou changer
              le dossier ». Annuler n'y change rien.
            </HelpText>
            <div style={rowStyle}>
              <Button onClick={() => void chooseFolder()}>Voir ou changer le dossier</Button>
              <Button onClick={() => void switchToBrowserMemory()}>Revenir à la mémoire du navigateur</Button>
            </div>
          </>
        )}

        {detailed && status === 'ready' && folderKind === 'disk' && (
          <>
            <p style={mutedStyle}>
              Emplacement : {folderLabel}, sur ce PC.
              <HelpToggle helpKey="memoire:emplacement" label="Emplacement" />
            </p>
            <HelpText helpKey="memoire:emplacement">
              Pour sauvegarder vos sessions ou les passer au téléphone, copiez ce dossier entier. Changer de dossier ne
              déplace rien : la mémoire devient celle du dossier choisi.
            </HelpText>
            {place?.state === 'ready' && place.oneDrive && <p style={mutedStyle}>{IN_ONEDRIVE_TEXT}</p>}
            <div style={rowStyle}>
              <Button onClick={() => void chooseFolder()}>Changer de dossier</Button>
            </div>
          </>
        )}

        {detailed && status === 'ready' && folderKind === 'device' && (
          <>
            <p style={mutedStyle}>Emplacement : {folderLabel}, dans le stockage interne du téléphone.</p>
            <div style={rowStyle}>
              <Button onClick={() => void chooseFolder()}>Changer de dossier</Button>
            </div>
          </>
        )}

        {library.duplicates.length > 0 && (
          <p style={mutedStyle}>
            {plural(library.duplicates.length, 'fichier')} en double ignoré{library.duplicates.length > 1 ? 's' : ''} : même
            trace sous un autre nom ({library.duplicates.join(', ')}).
          </p>
        )}
        {library.otherTracks.length > 0 && (
          <p style={mutedStyle}>
            {plural(library.otherTracks.length, 'fichier')}, même départ, autre trace : gardé{library.otherTracks.length > 1 ? 's' : ''}{' '}
            ({library.otherTracks.join(', ')}), l'autre trace est montrée.
          </p>
        )}
        {library.unreadable.length > 0 && (
          <p style={mutedStyle}>
            {plural(library.unreadable.length, 'GPX illisible')} dans le dossier : {library.unreadable.join(', ')}.
          </p>
        )}
        {library.tooLarge.length > 0 && (
          <p style={mutedStyle}>
            {plural(library.tooLarge.length, 'fichier')} de plus de {MAX_LISTED_FILE_BYTES / (1024 * 1024)} Mo laissé
            {library.tooLarge.length > 1 ? 's' : ''} de côté, trop gros pour être lu{library.tooLarge.length > 1 ? 's' : ''} : {library.tooLarge.join(', ')}.
          </p>
        )}

        {detailed && <PlaceSearchSetting />}
        {detailed && desktop && <SafetyCopyFolderSetting />}
        <SettingsOfferBanner />
        {detailed && status === 'ready' && <SettingsFiles />}
        {detailed && <ResetZone />}

        {alert}
      </div>
    </Card>
  );
}

/**
 * Recherche du lieu des sessions, propre à cet appareil (`usePlaceSearch`, lot 246) : la case, et une phrase
 * à découvert qui dit ce qui part en ligne.
 */
function PlaceSearchSetting() {
  const [on, setOn] = usePlaceSearch();
  return (
    <div className="ui-stack-2">
      <label className="ui-row-s2 ui-center">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        <span>Chercher le lieu des sessions</span>
      </label>
      <p style={mutedStyle}>
        Le lieu qui nomme une session est demandé en ligne d'après son départ et son arrivée, arrondis à une centaine de
        mètres. Case décochée, rien n'est envoyé : seuls les lieux que vous avez corrigés servent.
      </p>
    </div>
  );
}

export default MemoryStatus;
