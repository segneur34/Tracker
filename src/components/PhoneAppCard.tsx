import { useEffect, useState } from 'react';
import { errorMessage } from '../core/basics';
import { describePhoneAppInstall, installPhoneApp, phoneAppAvailable, phoneAppInfo, savePhoneApp, type PhoneAppInfo } from '../platform/phoneApp';
import Button from './ui/Button';
import './PhoneAppCard.css';

/** Ce qu'un geste a donné, à montrer sous les boutons. */
interface Outcome {
  ok: boolean;
  text: string;
}

/**
 * L'application du téléphone que le programme Windows emporte (`platform/phoneApp.ts`, lot 249, d'après Gtracker), dans
 * Réglages › Connexion, programme Windows seulement : sa version, « Enregistrer l'APK… » (fenêtre « Enregistrer sous »
 * de Windows) et « Installer par le câble », avec ce que chaque geste a donné, refus du téléphone en clair ; sans APK
 * (le programme du banc, ou une construction sans elle), la phrase qui le dit, sans bouton.
 */
function PhoneAppCard() {
  const [available] = useState(phoneAppAvailable);
  const [info, setInfo] = useState<PhoneAppInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    if (!available) return;
    let alive = true;
    phoneAppInfo().then(
      (read) => { if (alive) setInfo(read); },
      (err: unknown) => { if (alive) setOutcome({ ok: false, text: errorMessage(err) }); },
    );
    return () => { alive = false; };
  }, [available]);

  if (!available) return null;

  const run = async (action: () => Promise<Outcome | null>) => {
    if (busy) return;
    setBusy(true);
    setOutcome(null);
    try {
      setOutcome(await action());
    } catch (err) {
      setOutcome({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const save = () => run(async () => {
    const path = await savePhoneApp("Enregistrer l'application du téléphone");
    return path === null ? null : { ok: true, text: `APK enregistrée : ${path}` };
  });
  const install = () => run(async () => describePhoneAppInstall(await installPhoneApp()));

  return (
    <div className="ui-stack-3 phone-app" data-application={info === null ? 'lecture' : info.available ? 'oui' : 'non'}>
      <p className="ui-eyebrow ui-m-0">Application du téléphone</p>
      {info !== null && (
        <p className="ui-muted ui-text-s ui-m-0">
          {info.available ? `Tracker ${info.version} pour Android, la même version que ce programme.` : "Ce programme n'a pas l'application du téléphone."}
        </p>
      )}
      {info?.available && (
        <>
          <p className="ui-muted ui-text-s ui-m-0">
            {"Enregistrez le fichier, copiez-le sur le téléphone et ouvrez-le : Android demandera d'autoriser cette source. Par le câble, le débogage USB du téléphone doit être activé (voir « Par câble », plus haut)."}
          </p>
          <div className="ui-row-s2 ui-wrap">
            <Button size="s" className="phone-app__save" onClick={() => void save()} disabled={busy}>{"Enregistrer l'APK…"}</Button>
            <Button size="s" className="phone-app__install" onClick={() => void install()} disabled={busy}>Installer par le câble</Button>
          </div>
        </>
      )}
      {outcome !== null && (
        <p className={`ui-text-s ui-m-0 phone-app__outcome${outcome.ok ? '' : ' ui-danger-text'}`} role="status" data-issue={outcome.ok ? 'ok' : 'echec'}>
          {outcome.text}
        </p>
      )}
    </div>
  );
}

export default PhoneAppCard;
