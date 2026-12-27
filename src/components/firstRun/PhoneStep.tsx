import { useEffect, useRef, useState } from 'react';
import { formatShortDuration } from '../../core/units';
import { goToFirstRunStep } from '../../hooks/firstRunGuide';
import { useFirstRun } from '../../hooks/useFirstRun';
import { usePhoneApp } from '../../hooks/usePhoneApp';
import { useWirelessPhones, type WirelessPhonesView } from '../../hooks/useWirelessPhones';
import { IN_ONEDRIVE_TEXT, keptInText } from '../../library/firstRun';
import { AUTHORIZATION_NOTICE, describeWireless, firewallNotice, pairingAddress, remainingMs, wrongCodesText } from '../../library/wirelessPhone';
import { desktopMemoryPlace } from '../../platform/memoryFolder';
import Button from '../ui/Button';
import FirstRunFrame from './FirstRunFrame';
import PhoneDrawing from './PhoneDrawing';

/** L'application du téléphone que le programme emporte, à enregistrer dans un fichier ; rien s'il ne l'a pas. */
function PhoneAppHelp() {
  const { info, busy, outcome, save } = usePhoneApp((path) => `Fichier enregistré : ${path}`);
  if (!info?.available) return null;
  return (
    <details className="first-run__app">
      <summary>Tracker n'est pas encore sur le téléphone ?</summary>
      <div className="first-run__app-body">
        <p>Enregistrez son fichier d'installation, copiez-le sur le téléphone et ouvrez-le.</p>
        <Button disabled={busy} onClick={() => void save()}>Enregistrer l'application…</Button>
        {outcome !== null && <p className={outcome.ok ? 'first-run__quiet' : 'ui-danger-text'} role="status">{outcome.text}</p>}
      </div>
    </details>
  );
}

/** Le pare-feu de Windows qui bloque, avec « Autoriser Tracker » si cela suffit ; rien s'il laisse passer. */
function FirewallHelp({ view }: { view: WirelessPhonesView }) {
  const firewall = view.state ? firewallNotice(view.state) : null;
  if (firewall === null && view.authorizationMessage === null) return null;
  return (
    <div className="first-run__alert" role="status">
      {firewall !== null && <p><strong>{firewall.text}</strong>{firewall.canAuthorize && <> {AUTHORIZATION_NOTICE}</>}</p>}
      {view.authorizationMessage !== null && <p>{view.authorizationMessage}</p>}
      {firewall?.canAuthorize && <Button disabled={view.busy} onClick={() => void view.authorize()}>Autoriser Tracker</Button>}
    </div>
  );
}

/**
 * Deuxième étape : relier le téléphone par un code. « Relier mon téléphone » allume la liaison sans câble du PC si elle
 * est éteinte, puis demande le code dès que le PC écoute ; le téléphone relié, la fenêtre passe à la synchronisation. Tout
 * le reste (état, pare-feu, codes faux) est celui de Réglages › Connexion (`useWirelessPhones`).
 */
function PhoneStep({ onClose }: { onClose: () => void }) {
  const view = useWirelessPhones();
  const { elsewhere } = useFirstRun();
  const { state, pairing, pairingStatus, startPairing, busy } = view;
  /** Le code est demandé : il vient dès que le PC écoute, une seule fois par clic (`asked`). */
  const [wanted, setWanted] = useState(false);
  const asked = useRef(false);
  /** La panne du dernier geste, gardée à l'écran jusqu'au suivant ; le relevé suivant efface la sienne. */
  const [problem, setProblem] = useState<string | null>(null);
  const [seenError, setSeenError] = useState<string | null>(null);
  if (view.error !== seenError) {
    setSeenError(view.error);
    if (view.error !== null) {
      setProblem(view.error);
      setWanted(false);
    }
  }
  const listening = state?.actif === true && state.ecoute;

  useEffect(() => {
    if (!wanted || !asked.current || !listening || busy) return;
    asked.current = false;
    void startPairing().then(() => setWanted(false));
  }, [wanted, listening, busy, startPairing]);

  const linked = pairingStatus?.kind === 'linked';
  useEffect(() => {
    if (linked) goToFirstRunStep('sync');
  }, [linked]);

  const pair = () => {
    setProblem(null);
    asked.current = true;
    setWanted(true);
    if (state?.actif !== true) void view.setActive(true);
  };

  const waiting = wanted || busy;
  const wrongCodes = state !== null && pairing !== null ? wrongCodesText(state) : null;
  const failure = problem ?? (waiting ? null : view.error);
  const trouble = (
    <>
      <FirewallHelp view={view} />
      {failure !== null && <p className="ui-danger-text" role="status">{failure}</p>}
      {wrongCodes !== null && <p role="status">{wrongCodes}</p>}
    </>
  );

  if (pairing !== null && pairingStatus?.kind === 'waiting') {
    const left = formatShortDuration(Math.ceil(remainingMs(pairing.deadlineMs, view.nowMs) / 1000));
    const half = Math.ceil(pairing.code.length / 2);
    return (
      <FirstRunFrame title="Tapez ce code sur le téléphone" step="phone" screen="code" onClose={onClose}>
        <div className="first-run__two">
          <div className="first-run__fields">
            <div className="first-run__code num"><span>{pairing.code.slice(0, half)}</span><span>{pairing.code.slice(half)}</span></div>
            <p>Sur le téléphone : <strong>Réglages › Connexion</strong>, puis « Relier ».</p>
            <p className="first-run__quiet num" aria-live="off">
              Encore {left}. Si le téléphone demande une adresse : {pairingAddress(pairing)}
            </p>
            {trouble}
          </div>
          <PhoneDrawing>
            <span>Code affiché sur l'ordinateur</span>
            <span className="first-run__phone-input num">{pairing.code.slice(0, half)} {pairing.code.slice(half, half + 1)}…</span>
          </PhoneDrawing>
        </div>
      </FirstRunFrame>
    );
  }

  if (pairing !== null && pairingStatus?.kind === 'closed') {
    return (
      <FirstRunFrame title="Ce code n'est plus valable" step="phone" screen="code-expire" onClose={onClose}
        actions={<Button variant="primary" disabled={waiting} onClick={pair}>Nouveau code</Button>}>
        <p>Demandez-en un autre, puis tapez-le sur le téléphone.</p>
        {trouble}
      </FirstRunFrame>
    );
  }

  const status = state?.actif ? describeWireless(state) : null;
  const place = desktopMemoryPlace();
  return (
    <FirstRunFrame title="Reliez votre téléphone" step="phone" screen="telephone" onClose={onClose}
      actions={<Button variant="primary" disabled={waiting || state === null} onClick={pair}>Relier mon téléphone</Button>}>
      {elsewhere !== null && (
        <p>{keptInText(elsewhere)}{place?.state === 'ready' && place.oneDrive && ` ${IN_ONEDRIVE_TEXT}`}</p>
      )}
      <p>Vos sorties passeront du téléphone au PC par le Wi-Fi, sans câble. Cela se fait une seule fois.</p>
      <p>Ouvrez Tracker sur le téléphone, sur le même réseau que ce PC.</p>
      {state !== null && !state.actif && (
        <div className="first-run__note">Windows va vous demander d'autoriser Tracker sur le réseau : acceptez.</div>
      )}
      {waiting && <p className="first-run__quiet" role="status">Préparation de la liaison…</p>}
      {status !== null && status.kind !== 'listening' && <p role="status">{status.text}</p>}
      {trouble}
      <PhoneAppHelp />
    </FirstRunFrame>
  );
}

export default PhoneStep;
