import { usePhoneApp } from '../hooks/usePhoneApp';
import Button from './ui/Button';
import './PhoneAppCard.css';

/**
 * L'application du téléphone que le programme Windows emporte (`platform/phoneApp.ts`, lot 249, d'après Gtracker), dans
 * Réglages › Connexion, programme Windows seulement : sa version, « Enregistrer l'APK… » (fenêtre « Enregistrer sous »
 * de Windows) et « Installer par le câble », avec ce que chaque geste a donné, refus du téléphone en clair ; sans APK
 * (le programme du banc, ou une construction sans elle), la phrase qui le dit, sans bouton.
 */
function PhoneAppCard() {
  const { available, info, busy, outcome, save, install } = usePhoneApp((path) => `APK enregistrée : ${path}`);

  if (!available) return null;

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
