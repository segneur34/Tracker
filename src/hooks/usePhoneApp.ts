import { useEffect, useState } from 'react';
import { errorMessage } from '../core/basics';
import { describePhoneAppInstall, installPhoneApp, phoneAppAvailable, phoneAppInfo, savePhoneApp, type PhoneAppInfo } from '../platform/phoneApp';

/** Ce qu'un geste a donné, à montrer sous les boutons. */
interface Outcome {
  ok: boolean;
  text: string;
}

/**
 * L'application du téléphone que le programme Windows emporte (`platform/phoneApp.ts`) : ce qu'il en sait, un geste à la
 * fois (l'enregistrer, l'installer par le câble) et ce que ce geste a donné. Partagé par la carte de Réglages ›
 * Connexion (`PhoneAppCard`) et la fenêtre du premier lancement (lot 367). `savedText` : la phrase d'un fichier enregistré.
 */
export const usePhoneApp = (savedText: (path: string) => string) => {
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
    return path === null ? null : { ok: true, text: savedText(path) };
  });
  const install = () => run(async () => describePhoneAppInstall(await installPhoneApp()));

  return { available, info, busy, outcome, save, install };
};
