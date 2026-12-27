import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { askThen } from '../hooks/confirmDialog';
import Button from './ui/Button';
import Card from './ui/Card';
import HoldButton from './ui/HoldButton';
import { IconChevronDown, IconPause, IconPlay } from './icons';
import {
  forgetClosedIntervals, pauseIntervals, resumeIntervals, skipIntervalPhase, startIntervals, stopAndCloseIntervals, stopIntervals,
  useIntervalTimer,
  type IntervalTimerView,
} from '../hooks/useIntervalTimer';
import {
  lapStopwatch, pauseStopwatch, resetStopwatch, resumeStopwatch, startStopwatchRun, useStopwatch,
} from '../hooks/useStopwatch';
import { removeShownPreset, saveIntervalPreset, useIntervalSettings } from '../hooks/useSportSettings';
import {
  INTERVAL_LEAD_IN_S, MAX_INTERVAL_PRESETS, nextPhase, phaseName, sameWorkout, workoutBlocks, workoutDetail, workoutDurationS, workoutFromBlocks,
  workoutLabel, workoutReps,
  type IntervalBlock, type IntervalPreset, type WorkoutKind,
} from '../recording/intervalTimer';
import { formatStopwatch, type StopwatchState } from '../recording/stopwatch';
import { counterLaunchQuestion, type CounterKind } from '../recording/unrecordedCounter';
import { WORKOUT_LISTS } from '../recording/workoutLists';
import IntervalRing from './IntervalRing';
import WorkoutBlocksEditor from './WorkoutBlocksEditor';
import './IntervalCard.css';

/**
 * Compteur du fractionné, sur la page Enregistrer (§10, point 89) : la
 * séance, repliée, ses blocs sous une flèche (`WorkoutBlocksEditor`), les séances gardées
 * (gérées aussi sur la page Séances), « Lancer le compteur », puis la phase
 * en cours en grand et ses commandes. Il vit à côté
 * de l'enregistrement sans en dépendre : lancé avant, pendant ou sans lui,
 * après confirmation quand rien n'enregistre (`counterLaunchQuestion`).
 * Une bascule montre à sa place le chronomètre libre (`useStopwatch`).
 * Au Timer (25/10), les séances sont celles du Timer, et la séance lancée
 * n'ira dans aucune session ; « Modifier », à droite d'« Arrêter », arrête
 * la séance et rend l'éditeur sur elle (26/10).
 * Une séance close (finie ou arrêtée) s'oublie quand la carte s'ouvre ou se
 * ferme (on quitte la page) : en revenant, l'éditeur, jamais l'écran
 * « terminée » (26/10).
 */

/** Sans enregistrement, lancer demande d'abord confirmation. */
const askLaunch = (what: CounterKind, recording: boolean, launch: () => void): void =>
  askThen(counterLaunchQuestion(what, recording), launch);

/**
 * Choix de la séance, séances gardées du genre, lancement. La séance est repliée (lot 359) : son nom, ses répétitions, sa
 * durée ; la flèche ouvre ses blocs, « Garder cette séance » et la note. Elle reste ouverte tant qu'elle n'est pas
 * valable, et s'ouvre d'elle-même après « Modifier » (`startOpen`).
 */
function WorkoutEditor({ kind, recording, muscu, startOpen, onLaunch }: {
  kind: WorkoutKind; recording: boolean; muscu: boolean; startOpen: boolean; onLaunch: () => void;
}) {
  const { presets, last } = useIntervalSettings(kind);
  const [blocks, setBlocks] = useState<IntervalBlock[]>(() => workoutBlocks(last));
  const [naming, setNaming] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState(startOpen);
  const workout = workoutFromBlocks(blocks);
  const open = unfolded || workout === null;
  const kept = workout && presets.find((p) => sameWorkout(p.workout, workout));
  const save = () => {
    if (naming === null || !workout) return;
    saveIntervalPreset(kind, naming, workout);
    setNaming(null);
  };
  const launch = () => {
    if (!workout) return;
    askLaunch('compteur', recording, () => {
      onLaunch();
      startIntervals(workout, kind);
    });
  };
  const askRemove = (preset: IntervalPreset) => {
    askThen(`Supprimer la séance « ${preset.name} » ?`, () => removeShownPreset(kind, preset), { danger: true });
  };

  return (
    <>
      {presets.length > 0 && (
        <div className="ivl-presets" aria-label="Séances gardées">
          {presets.map((p) => (
            <span key={p.id} className="ivl-preset">
              <button type="button" className="ivl-preset__pick" aria-pressed={workout !== null && sameWorkout(p.workout, workout)}
                onClick={() => setBlocks(workoutBlocks(p.workout))} title={workoutLabel(p.workout)}>
                {p.name}
                {p.name !== workoutLabel(p.workout) && <span className="ivl-preset__detail">{workoutLabel(p.workout)}</span>}
              </button>
              <button type="button" className="ivl-preset__remove" aria-label={`Supprimer ${p.name}`} onClick={() => askRemove(p)}>×</button>
            </span>
          ))}
        </div>
      )}
      <button type="button" className="ivl-fold" aria-expanded={open} disabled={workout === null} onClick={() => setUnfolded(!open)}>
        <span className="ivl-fold__text">
          <span className="ivl-fold__name">{kept && kept.name !== workoutLabel(kept.workout) ? kept.name : 'Séance à lancer'}</span>
          <span className="ivl-fold__reps">{workout ? workoutReps(workout) : 'À compléter'}</span>
          {workout && <span className="ivl-fold__detail">{workoutDetail(workout)}</span>}
        </span>
        <span className="ivl-fold__arrow"><IconChevronDown size={22} /></span>
      </button>
      {open && <div className="ivl-unfolded"><WorkoutBlocksEditor blocks={blocks} onChange={setBlocks} /></div>}
      {open && naming !== null ? (
        <div className="ivl-actions">
          <input value={naming} maxLength={40} autoFocus placeholder={workout ? workoutLabel(workout) : ''} aria-label="Nom de la séance"
            className="ui-field ivl-name" onChange={(e) => setNaming(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setNaming(null); }} />
          <Button onClick={save} disabled={!workout}>Garder</Button>
          <Button variant="ghost" onClick={() => setNaming(null)}>Annuler</Button>
        </div>
      ) : (
        <div className="ivl-actions">
          <Button variant="primary" size="l" className="ivl-launch" disabled={!workout} onClick={launch}>
            <IconPlay size={20} />
            Lancer le compteur
          </Button>
          {open && <Button onClick={() => setNaming('')} disabled={!workout || presets.length >= MAX_INTERVAL_PRESETS}>Garder cette séance</Button>}
        </div>
      )}
      {open && <p className="ivl-note">
        {kind === 'timer' && muscu
          ? 'La séance faite pendant la muscu est rangée avec elle : ses phases se posent sur la courbe de FC.'
          : kind === 'timer'
          ? 'Sans GPS ni session : le compteur seul.'
          : recording
            ? "Les répétitions faites pendant l'enregistrement sont rangées avec la session."
            : 'Le compteur tourne seul ou avec un enregistrement, lancé avant ou après lui.'}
        {' '}<Link to={WORKOUT_LISTS[kind].listPath}>Gérer les séances</Link>
      </p>}
    </>
  );
}

/** Appui qui arrête la séance du compteur (25/10) : 1 s, pour qu'un geste involontaire ne la coupe pas. */
const COUNTER_STOP_HOLD_MS = 1000;
const counterStopHoldMs = () => COUNTER_STOP_HOLD_MS;


/**
 * Vue « Compteur » : la séance à lancer, ou celle en cours. `recording` : un enregistrement tourne.
 * `stopRecording` : à la fin de la séance, « terminée » ou « arrêtée » (lot 143), le bouton tenu qui
 * arrête l'enregistrement, proposé à côté de « Clore le timer » ; jamais d'arrêt seul (31/10, lot 103).
 * « Clore le timer » (lot 143, ex-« Fermer ») ferme le compteur et retire sa notification, jamais l'enregistrement.
 */
function CounterView({ kind, recording, muscu, timer, stopRecording }: {
  kind: WorkoutKind; recording: boolean; muscu: boolean; timer: IntervalTimerView; stopRecording?: ReactNode;
}) {
  const { run, state, error } = timer;
  /** « Modifier » vient d'être confirmé : la séance rendue s'ouvre sur ses blocs, jusqu'au prochain départ. */
  const [editing, setEditing] = useState(false);
  /** « Modifier » au Timer : la séance en cours s'arrête, après confirmation. */
  const askEdit = () => askThen('Arrêter la séance pour la modifier ?', () => {
    setEditing(true);
    stopAndCloseIntervals();
  });

  if (!run || !state) {
    return <WorkoutEditor kind={kind} recording={recording} muscu={muscu} startOpen={editing} onLaunch={() => setEditing(false)} />;
  }

  if (state.status === 'finished' || state.status === 'stopped') {
    return (
      <>
        <div className="ivl-done">
          <strong>{state.status === 'finished' ? 'Séance terminée' : 'Séance arrêtée'}</strong>
          <span>{workoutLabel(run.workout)}</span>
        </div>
        <div className="ivl-actions">
          <Button compact onClick={stopAndCloseIntervals}>Clore le timer</Button>
          {recording && stopRecording}
        </div>
      </>
    );
  }

  const phase = state.phase!;
  const paused = state.status === 'paused';
  // Reste de la séance, compte à rebours du départ ôté.
  const leftS = Math.min(workoutDurationS(run.workout), workoutDurationS(run.workout) + INTERVAL_LEAD_IN_S - state.elapsedS);
  return (
    <>
      <IntervalRing phase={phase} next={nextPhase(run.workout, phase)} remainingMs={state.remainingMs} leftS={leftS} paused={paused}
        summary={workoutBlocks(run.workout).length > 1 ? workoutLabel(run.workout) : null} />
      <div className="ivl-actions ivl-actions--live">
        {paused ? (
          <Button variant="primary" compact onClick={resumeIntervals}><IconPlay size={18} />Reprendre</Button>
        ) : (
          <Button compact onClick={pauseIntervals}><IconPause size={18} />Pause</Button>
        )}
        <Button compact onClick={skipIntervalPhase}>Passer</Button>
        <HoldButton compact onHold={stopIntervals} getHoldMs={counterStopHoldMs} label="Arrêter" sub="le timer" dialTitle="Arrêter le timer" />
        {kind === 'timer' && <Button variant="ghost" compact onClick={askEdit}>Modifier</Button>}
      </div>
      {error && <div className="ui-alert ui-alert--danger">{error}</div>}
    </>
  );
}

/** Vue « Chrono » : chronomètre libre, avec ses tours, le dernier en haut. */
function StopwatchView({ state, recording }: { state: StopwatchState | null; recording: boolean }) {
  if (!state) {
    return (
      <>
        <div className="ivl-live">
          <span className="ivl-live__clock num">{formatStopwatch(0)}</span>
          <span className="ivl-live__left">Libre, à côté du compteur et de l'enregistrement : départ, tours, arrêt.</span>
        </div>
        <div className="ivl-actions">
          <Button variant="primary" size="l" className="ivl-launch" onClick={() => askLaunch('chrono', recording, startStopwatchRun)}><IconPlay size={20} />Départ</Button>
        </div>
      </>
    );
  }
  const paused = state.status === 'paused';
  const best = state.laps.length > 1 ? Math.min(...state.laps.map((l) => l.lapMs)) : null;
  return (
    <>
      <div className="ivl-live">
        {paused && <span className="ivl-live__phase">À l'arrêt</span>}
        <span className="ivl-live__clock num">{formatStopwatch(state.elapsedMs)}</span>
        <span className="ivl-live__left num">Tour {state.laps.length + 1} · {formatStopwatch(state.currentLapMs)}</span>
      </div>
      <div className="ivl-actions">
        {paused ? (
          <>
            <Button variant="primary" compact onClick={resumeStopwatch}><IconPlay size={18} />Reprendre</Button>
            <Button variant="danger" compact onClick={resetStopwatch}>Remise à zéro</Button>
          </>
        ) : (
          <>
            <Button variant="primary" compact onClick={lapStopwatch}>Tour</Button>
            <Button compact onClick={pauseStopwatch}><IconPause size={18} />Arrêt</Button>
          </>
        )}
      </div>
      {state.laps.length > 0 && (
        <table className="ivl-laps num">
          <thead>
            <tr><th>Tour</th><th>Temps</th><th>Cumul</th></tr>
          </thead>
          <tbody>
            {[...state.laps].reverse().map((lap) => (
              <tr key={lap.n} className={lap.lapMs === best ? 'ivl-laps__best' : undefined}>
                <td>{lap.n}</td>
                <td>{formatStopwatch(lap.lapMs)}</td>
                <td>{formatStopwatch(lap.totalMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

type CardView = 'compteur' | 'chrono';

/**
 * Carte du compteur, deux vues par une bascule : le compteur (séances du
 * fractionné, ou du Timer selon `kind`) et le chronomètre libre. Celle qu'on
 * ne regarde pas, si elle tourne, se rappelle en pastille sur son bouton.
 * `recording` : un enregistrement tourne.
 */
function IntervalCard({ kind = 'fractionne', recording, muscu = false, stopRecording, fold }: {
  kind?: WorkoutKind;
  recording: boolean;
  /** Carte repliable (muscu en direct, lot 228) : l'état de repli est gardé par la page ; les vues restent montées, rien ne s'arrête. */
  fold?: { folded: boolean; onToggle: () => void };
  /** Bouton qui arrête l'enregistrement (celui de la page, tenu), proposé à la fin de la séance pendant un enregistrement. */
  stopRecording?: ReactNode;
  /** Séances du Timer pour une muscu (lot I du 25/10) : la séance va dans la session. */
  muscu?: boolean;
}) {
  const timer = useIntervalTimer();
  const { state: chrono } = useStopwatch();
  const counterLive = timer.state?.status === 'running' || timer.state?.status === 'paused';
  // Ouverte sur le chrono quand lui seul est lancé.
  const [shown, setShown] = useState<CardView>(() => (chrono && !timer.run ? 'chrono' : 'compteur'));
  // Séance close oubliée à l'ouverture et à la fermeture de la carte (on quitte la page).
  useEffect(() => {
    forgetClosedIntervals();
    return forgetClosedIntervals;
  }, []);

  const counterBadge = shown === 'chrono' && counterLive && timer.run && timer.state?.phase
    ? phaseName(timer.state.phase) : null;
  const chronoBadge = shown === 'compteur' && chrono
    ? `${formatStopwatch(chrono.elapsedMs)}${chrono.status === 'paused' ? ' · arrêt' : ''}` : null;
  const phaseClass = shown === 'compteur' && counterLive && timer.state?.phase ? ` ivl--${timer.state.phase.kind}` : '';

  const what = shown === 'chrono' ? 'le chrono' : 'le compteur';
  if (fold?.folded) {
    return <Button variant="secondary" block onClick={fold.onToggle}>Afficher {what}</Button>;
  }

  return (
    <Card className={`ivl${phaseClass}`} aria-label="Compteur">
      <div className="ivl-switch" role="group" aria-label="Compteur ou chrono">
        <button type="button" className="ivl-switch__pick" aria-pressed={shown === 'compteur'} onClick={() => setShown('compteur')}>
          Compteur
          {counterBadge && <span className="ivl-switch__badge num">{counterBadge}</span>}
        </button>
        <button type="button" className="ivl-switch__pick" aria-pressed={shown === 'chrono'} onClick={() => setShown('chrono')}>
          Chrono
          {chronoBadge && <span className="ivl-switch__badge num">{chronoBadge}</span>}
        </button>
      </div>
      {shown === 'compteur' ? <CounterView kind={kind} recording={recording} muscu={muscu} timer={timer} stopRecording={stopRecording} /> : <StopwatchView state={chrono} recording={recording} />}
      {fold && <Button size="s" variant="secondary" onClick={fold.onToggle}>Réduire {what}</Button>}
    </Card>
  );
}

export default IntervalCard;
