import { dayMonthYearTime } from '../core/calendar';
import { useState, type ChangeEvent } from 'react';
import {
  adoptSettingsFile, importSettingsFile, keepOwnSettings, renameDevice, useLibraryFields, type SettingsFileInfo,
} from '../hooks/useSessionLibrary';
import { DEVICE_NAME_MAX } from '../library/settingsFile';
import { isNativeApp } from '../platform/runtime';
import { HelpText, HelpToggle } from './Help';
import Button from './ui/Button';
import Dialog from './ui/Dialog';
import { plural } from '../core/basics';

/**
 * Réglages par appareil (§10, point 90), dans Réglages › Mémoire : le nom de
 * cet appareil, qui nomme son fichier dans `reglages/`, et la liste des
 * fichiers du dossier, avec « Reprendre » sur ceux des autres appareils.
 * « Importer un fichier de réglages » range un fichier choisi à la main, puis
 * propose de le reprendre : seul moyen là où l'on ne peut rien déposer dans
 * la mémoire (celle du navigateur, sous Firefox). `SettingsOfferBanner` propose les réglages d'un autre appareil
 * quand ils diffèrent de ceux-ci (carte Mémoire, en tête des bibliothèques comme dans Réglages ; lot 242-3, d'après
 * Gtracker) : rien n'est remplacé sans « Remplacer » dans une fenêtre de l'application. Le matériel, les séances
 * gardées, les réglages des tests et le profil passent sans question (lot 361) : le bandeau n'en parle pas et ne les
 * prend pas, « Reprendre » remplace tout.
 */


const mutedStyle = { margin: 0, color: 'var(--muted)', fontSize: 'var(--text-s)', lineHeight: 1.5 } as const;

/**
 * Confirmation avant de prendre les réglages d'un autre appareil, depuis le bandeau, la liste ou un import :
 * « Remplacer » les prend (la page se recharge ensuite), « Annuler », × ou le fond ne changent rien.
 * `scope` : `question` depuis le bandeau, `tout` ailleurs (`adoptSettingsFile`). `onClose` dit si l'on a pris.
 */
function AdoptSettingsDialog({ file, scope, onClose }: {
  file: SettingsFileInfo;
  scope: 'tout' | 'question';
  onClose: (adopted: boolean) => void;
}) {
  const cancel = () => onClose(false);
  const confirm = () => {
    void adoptSettingsFile(file.fileName, scope);
    onClose(true);
  };
  const here = isNativeApp() ? 'ce téléphone' : 'cet ordinateur';
  return (
    <Dialog title={`Prendre les réglages de « ${file.name} » ?`} onClose={cancel}>
      <div className="ui-stack-2">
        <p className="ui-m-0">
          {scope === 'question'
            ? `Ils remplacent ceux de ${here} : activités et leurs réglages. Le matériel, les séances gardées et le profil passent d'eux-mêmes d'un appareil à l'autre.`
            : `Ils remplacent ceux de ${here} : activités et leurs réglages, matériel, profil du pratiquant, séances gardées.`}
        </p>
        <p className="ui-hint">Une session dont l'activité n'existe pas dans ces réglages s'affichera sous le nom de son calcul.</p>
      </div>
      <div className="ui-row-s2 ui-wrap ui-mt-12">
        <Button variant="ghost" onClick={cancel}>Annuler</Button>
        <Button variant="primary" onClick={confirm}>Remplacer</Button>
      </div>
    </Dialog>
  );
}

/**
 * Bandeau des réglages d'un autre appareil, montré seulement quand ils diffèrent de ceux-ci, sur l'ordinateur comme
 * sur le téléphone : « Garder les miens », ou « Prendre ceux de … » puis la confirmation. Il reste jusqu'à la réponse.
 */
export function SettingsOfferBanner() {
  const { settingsOffer } = useLibraryFields('settingsOffer');
  /** Fichier dont la confirmation est ouverte. */
  const [confirming, setConfirming] = useState<string | null>(null);
  if (!settingsOffer) return null;
  return (
    <div className="ui-alert ui-alert--warning ui-stack-2">
      <span>
        Les réglages de <strong>« {settingsOffer.name} »</strong> sont différents de ceux de {isNativeApp() ? 'ce téléphone' : 'cet ordinateur'}.
      </span>
      <span className="ui-row-s2 ui-wrap">
        <Button size="s" onClick={() => keepOwnSettings(settingsOffer.fileName)}>Garder les miens</Button>
        <Button size="s" variant="primary" onClick={() => setConfirming(settingsOffer.fileName)}>Prendre ceux de « {settingsOffer.name} »</Button>
      </span>
      {confirming === settingsOffer.fileName && <AdoptSettingsDialog file={settingsOffer} scope="question" onClose={() => setConfirming(null)} />}
    </div>
  );
}

function SettingsFiles() {
  const { deviceName, settingsFiles, folderKind } = useLibraryFields('deviceName', 'settingsFiles', 'folderKind');
  /** Nom en cours de saisie ; `null` : celui de l'appareil. */
  const [draft, setDraft] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** Compte rendu du dernier import d'un fichier de réglages. */
  const [importNote, setImportNote] = useState<{ text: string; failed: boolean } | null>(null);
  /** Fichier dont la confirmation « Prendre les réglages » est ouverte ; `imported` : il vient d'être importé. */
  const [adopting, setAdopting] = useState<{ file: SettingsFileInfo; imported: boolean } | null>(null);

  const commit = async () => {
    if (draft === null) return;
    const reason = await renameDevice(draft);
    setRefusal(reason);
    if (reason === null) setDraft(null);
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    const result = await importSettingsFile(picked);
    if ('refusal' in result) {
      setImportNote({ text: result.refusal, failed: true });
      return;
    }
    setImportNote(null);
    setAdopting({ file: result.file, imported: true });
  };

  /** Confirmation fermée : un fichier importé et laissé reste dans la liste, et la phrase le dit. */
  const closeAdopting = (adopted: boolean) => {
    if (adopting?.imported && !adopted) {
      setImportNote({ text: `« ${adopting.file.name} » est dans la liste : « Reprendre » quand vous voudrez.`, failed: false });
    }
    setAdopting(null);
  };

  return (
    <div className="ui-stack-2">
      <strong className="set-files-title">
        Réglages<HelpToggle helpKey="memoire:reglages" label="Réglages par appareil" />
      </strong>
      <HelpText helpKey="memoire:reglages">
        {folderKind === 'browser'
          ? "Chaque appareil range ses réglages sous son nom (Tracker › reglages). Pour reprendre ceux d'un autre : « Importer un fichier de réglages », puis choisissez son fichier."
          : "Chaque appareil range ses réglages sous son nom (Tracker › reglages). Pour reprendre ceux d'un autre : copiez son fichier dans ce dossier, puis « Mettre à jour » et « Reprendre », ou « Importer un fichier de réglages »."}
      </HelpText>
      <label className="ui-row-s2 ui-center ui-wrap ui-text-s">
        <span>Nom de cet appareil<HelpToggle helpKey="memoire:appareil" label="Nom de cet appareil" /></span>
        <input value={draft ?? deviceName} maxLength={DEVICE_NAME_MAX} className="ui-field ui-field--s ui-w-180"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') { setDraft(null); setRefusal(null); }
          }} />
      </label>
      <HelpText helpKey="memoire:appareil">Nomme le fichier de réglages de cet appareil.</HelpText>
      {refusal && <p style={{ ...mutedStyle, color: 'var(--danger)' }}>{refusal}</p>}
      <ul className="set-files-list">
        {settingsFiles.map((file) => (
          <li key={file.fileName} className="set-files-row">
            <span className="ui-stack ui-min-w-0">
              <strong className="ui-text-m">{file.name}</strong>
              <span className="num" style={mutedStyle}>
                {plural(file.activityCount, 'activité')} · modifiés le {dayMonthYearTime(file.savedAt)}
              </span>
            </span>
            {file.own
              ? <span style={{ ...mutedStyle, fontWeight: 600 }}>cet appareil</span>
              : <Button size="s" onClick={() => setAdopting({ file, imported: false })}>Reprendre</Button>}
          </li>
        ))}
      </ul>
      <div>
        <label className="ui-btn ui-btn--secondary ui-btn--s">
          Importer un fichier de réglages
          <input type="file" accept=".json,application/json" hidden onChange={(e) => void handleImport(e)} />
        </label>
      </div>
      {adopting && <AdoptSettingsDialog file={adopting.file} scope="tout" onClose={closeAdopting} />}
      {importNote && <p style={{ ...mutedStyle, color: importNote.failed ? 'var(--danger)' : 'var(--muted)' }}>{importNote.text}</p>}
    </div>
  );
}

export default SettingsFiles;
