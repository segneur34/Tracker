import { useState } from 'react';
import {
  answerPhoneSyncQuestion, authorizePhoneSyncFirewall, openSafetyCopyFolder, reopenPhoneSyncQuestion, type PhoneSyncAnswer, type PhoneSyncStep,
} from '../hooks/useSessionLibrary';
import {
  computerScanText, describeQuestion, describeWait, syncAdvice, syncProgressText, syncStepText,
  type SyncQuestion, type SyncReport, type SyncReportRow, type SyncWait,
} from '../library/syncReport';
import { AUTHORIZATION_NOTICE } from '../library/wirelessPhone';
import { phoneCableAvailable } from '../platform/phoneCable';
import { wirelessAvailable } from '../platform/wirelessPhone';
import { IconChevronRight } from './icons';
import InterruptedCopies from './InterruptedCopies';
import Button from './ui/Button';
import './PhoneSyncButton.css';

/**
 * Les écrans d'une synchronisation avec le téléphone : l'avancement, l'attente, la question et le compte rendu. Montrés
 * par la fenêtre de « Synchroniser » (`PhoneSyncButton.tsx`, qui dit la règle de chacun) et par celle du premier
 * lancement (`firstRun/SyncStep.tsx`, lot 367) ; le cadre et le titre sont à elles.
 */

const answer = (a: PhoneSyncAnswer) => () => void answerPhoneSyncQuestion(a);

/** Avancement : une phrase et une barre, sans nombres tant que le total n'est pas connu. */
export function ProgressView({ step }: { step: PhoneSyncStep }) {
  const busy = step.step === 'computerBusy';
  const text = step.step === 'syncing' ? syncProgressText(step.done, step.total)
    : busy ? computerScanText(step.done, step.total)
      : syncStepText(step.step === 'comparing' ? 'comparing' : 'searching');
  const counted = (step.step === 'syncing' || busy) && step.total > 0;
  const advice = step.step === 'syncing' || step.step === 'comparing' || busy ? syncAdvice(step.channel, step.step === 'syncing' && step.first) : [];
  return (
    <div className="phone-sync__body" aria-live="polite">
      <p className="num">{text}</p>
      <progress className="phone-sync__bar" value={counted ? step.done : undefined} max={counted ? step.total : undefined} aria-label={text} />
      {advice.map((line) => <p key={line}>{line}</p>)}
      <p className="phone-sync__hint">
        {busy ? "L'échange avec le téléphone commence juste après." : 'Vous pouvez fermer cette boîte : la synchronisation continue.'}
      </p>
    </div>
  );
}

/** L'attente : quoi faire sur le téléphone, le pare-feu qui bloque, et « Annuler ». Elle repart seule. */
export function WaitView({ wait, atMs, firewallMessage, onCancel }: {
  wait: SyncWait;
  atMs: number;
  firewallMessage: string | null;
  onCancel: () => void;
}) {
  const text = describeWait(wait, atMs);
  const authorize = wait.firewall?.canAuthorize === true && wirelessAvailable();
  return (
    <>
      <div className="phone-sync__body" aria-live="polite">
        {text.alert !== null && <Alert text={text.alert} />}
        {wait.firewall !== null && (
          <div className="phone-sync__note phone-sync__firewall">
            <p>
              <strong>{wait.firewall.text}</strong>
              {authorize && <> {AUTHORIZATION_NOTICE}</>}
            </p>
            {firewallMessage !== null && <p className="ui-danger-text">{firewallMessage}</p>}
          </div>
        )}
        {text.lead !== null && <p>{text.lead}</p>}
        {text.folder !== null && <code className="phone-sync__folder">{text.folder}</code>}
        {text.steps.length > 0 && (
          <>
            <p>Sur le téléphone :</p>
            <ul className="phone-sync__steps">{text.steps.map((s) => <li key={s}>{s}</li>)}</ul>
          </>
        )}
        {text.closing !== null && <p><strong>{text.closing}</strong></p>}
        {text.notes.map((note) => <p key={note} className="phone-sync__hint">{note}</p>)}
        {wait.detail !== null && <Detail text={wait.detail} />}
      </div>
      <div className="phone-sync__actions">
        <Button variant={authorize ? 'secondary' : 'primary'} onClick={onCancel}>Annuler</Button>
        {authorize && <Button variant="primary" className="phone-sync__authorize" onClick={() => void authorizePhoneSyncFirewall()}>Autoriser Tracker</Button>}
      </div>
    </>
  );
}

/** Lignes qui se déplient en noms : le geste, ce qu'il a touché, puis la liste. */
function Rows({ rows, open = false }: { rows: SyncReportRow[]; open?: boolean }) {
  return (
    <div className="phone-sync__rows">
      {rows.map((row, i) => (
        <details key={`${row.label}-${i}`} className="phone-sync__row" open={open}>
          <summary>
            <strong className="phone-sync__row-label">{row.label}</strong>
            <span className="phone-sync__row-text num">{row.text}</span>
            <IconChevronRight size={14} className="phone-sync__row-mark" aria-hidden="true" />
          </summary>
          <ul className="phone-sync__names num">
            {row.names.map((name, j) => <li key={`${name}-${j}`}>{name}</li>)}
          </ul>
        </details>
      ))}
    </div>
  );
}

/** La première chose à faire, en tête, en gras et en rouge (« Allumez l'écran du téléphone sur Tracker. », lot 269). */
function Alert({ text }: { text: string }) {
  return <p className="ui-danger-text"><strong>{text}</strong></p>;
}

/** Une raison technique, repliée sous « Détail ». */
export function Detail({ text }: { text: string }) {
  return (
    <details className="phone-sync__detail">
      <summary>Détail</summary>
      <p>{text}</p>
    </details>
  );
}

/** Le dossier des anciennes versions gardées, et « Ouvrir le dossier » ; `folder` nul : seulement les notes. */
export function ReportExtras({ said, succeeded }: { said: SyncReport; succeeded: boolean }) {
  const [openProblem, setOpenProblem] = useState<string | null>(null);
  const openFolder = (folder: string) => {
    setOpenProblem(null);
    void openSafetyCopyFolder(folder).then(setOpenProblem);
  };
  return (
    <>
      {said.folder && <code className="phone-sync__folder">{said.folder}</code>}
      {said.folder && phoneCableAvailable() && (
        <div className="ui-row-s2 ui-wrap">
          <Button size="s" onClick={() => openFolder(said.folder ?? '')}>Ouvrir le dossier</Button>
        </div>
      )}
      {openProblem !== null && <p className="ui-danger-text" role="status">{openProblem}</p>}
      {said.detail && <Detail text={said.detail} />}
      {said.rows.length > 0 && <Rows rows={said.rows} />}
      {said.notes.map((note, i) => (
        <div key={i} className="phone-sync__note">
          <p>{note.text}</p>
          {note.detail && <Detail text={note.detail} />}
        </div>
      ))}
      {succeeded && <InterruptedCopies />}
    </>
  );
}

/**
 * Le compte rendu ; `succeeded` : la synchronisation est allée au bout, les copies interrompues d'avant peuvent partir ;
 * `onRestart` : « Recommencer » et « Réessayer ».
 */
export function ReportView({ said, succeeded, onRestart, onClose }: { said: SyncReport; succeeded: boolean; onRestart: () => void; onClose: () => void }) {
  const extra = said.action === 'restart' ? { label: 'Recommencer', onClick: onRestart }
    : said.action === 'retry' ? { label: 'Réessayer', onClick: onRestart }
      : said.action === 'answer' ? { label: 'Répondre', onClick: reopenPhoneSyncQuestion }
        : null;
  return (
    <>
      <div className="phone-sync__body" aria-live="polite">
        {said.alert !== null && <Alert text={said.alert} />}
        {said.paragraphs.map((text, i) => <p key={i}>{text}</p>)}
        <ReportExtras said={said} succeeded={succeeded} />
      </div>
      <div className="phone-sync__actions">
        {extra && <Button variant="primary" onClick={extra.onClick}>{extra.label}</Button>}
        <Button variant={extra ? 'secondary' : 'primary'} onClick={onClose}>Fermer</Button>
      </div>
    </>
  );
}

export function QuestionView({ question }: { question: SyncQuestion }) {
  const text = describeQuestion(question);
  const guard = question.kind === 'guard';
  return (
    <>
      <div className="phone-sync__body">
        <p>{text.intro}</p>
        {text.rows.length > 0 && <Rows rows={text.rows} open />}
        {text.names.length > 0 && (
          <ul className="phone-sync__names phone-sync__names--list num">
            {text.names.map((name, i) => <li key={`${name}-${i}`}>{name}</li>)}
          </ul>
        )}
        {text.ask !== null && <p>{text.ask}</p>}
      </div>
      <div className="phone-sync__actions">
        <Button variant="secondary" onClick={answer(guard ? 'keepAll' : 'keepHeld')}>{text.keepLabel}</Button>
        <Button variant="danger" onClick={answer(guard ? 'deleteBoth' : 'removeHeld')}>{text.removeLabel}</Button>
      </div>
      <p className="phone-sync__hint">{text.hint}</p>
    </>
  );
}
