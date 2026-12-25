import { plainError } from '../platform/errorText';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useBeltLive } from '../hooks/useBeltLive';
import { useRecorderStatus } from '../hooks/useRecorder';
import type { HeartDevice } from '../core/watchHeartRate';
import { beltKindOf, beltLabels } from '../platform/beltList';
import {
  RECORDING_BELT_HOLDER, addSavedBelt, beltHeldBy, bluetoothReady, chooseSavedBelt, forgetSavedBelt, heartRateSupported, heldBeltAddress,
  holdBelt, markSavedBelt, releaseBelt, savedBelt, savedBelts, scanBelts, stopBeltScan,
  type FoundBelt, type HeartRateBelt,
} from '../platform/heartRate';
import BeltStatus from './BeltStatus';
import { SettingRow } from './Help';
import Button from './ui/Button';

/** Nom de la connexion prise par l'essai, rendue en quittant la page. */
const HOLDER = 'reglages';

/** Ce que peut être un appareil retenu (lot 341) ; rien n'est choisi d'office. */
const KIND_CHOICES: { value: HeartDevice; label: string }[] = [{ value: 'ceinture', label: 'Ceinture' }, { value: 'montre', label: 'Montre' }];

/** Force du signal, en dBm, au-dessus de laquelle un appareil est dit « proche », puis « à portée » ; en dessous, « loin ». */
const SIGNAL_NEAR_DBM = -60;
const SIGNAL_IN_RANGE_DBM = -80;
const signalLabel = (rssi: number): string => (rssi >= SIGNAL_NEAR_DBM ? 'proche' : rssi >= SIGNAL_IN_RANGE_DBM ? 'à portée' : 'loin');

/**
 * Partie « ceintures » du bloc « Connexion » de Réglages : les ceintures et montres retenues sur ce
 * téléphone (lot 198), ajoutées par une recherche, essayées (fréquence en
 * direct), choisies ou oubliées. L'application s'en souvient de plusieurs et
 * n'en lit qu'une à la fois : celle « utilisée au prochain départ »
 * (`platform/heartRate.ts`), que chaque activité de course, de vélo ou de
 * fractionné propose à l'enregistrement si sa case est cochée. L'état de la
 * connexion se lit toujours, essai ou enregistrement en cours ; une recherche
 * dit, pour chaque appareil retenu, s'il est à portée, et propose les autres : en ajouter un demande d'abord si c'est
 * une ceinture ou une montre (25/12).
 * Pendant un enregistrement, rien ne change l'appareil utilisé : « Utiliser »,
 * « Oublier », la marque « Ceinture » ou « Montre » et l'essai d'un autre sont grisés.
 */
function HeartRateBeltSettings() {
  const [belts, setBelts] = useState<HeartRateBelt[]>(savedBelts);
  const [active, setActive] = useState<HeartRateBelt | null>(savedBelt);
  const [found, setFound] = useState<FoundBelt[] | null>(null);
  /** Appareil trouvé et touché, avant de dire si c'est une ceinture ou une montre ; `null` : aucun. */
  const [adding, setAdding] = useState<FoundBelt | null>(null);
  const [scanning, setScanning] = useState(false);
  /** Adresse de l'appareil en essai, `null` sans essai. */
  const [testing, setTesting] = useState<string | null>(null);
  const live = useBeltLive();
  const { state } = live;
  const busy = useRecorderStatus() !== 'idle';
  const [bluetoothOff, setBluetoothOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  /** Numéro de la dernière recherche : une recherche annulée ne montre pas ses résultats. */
  const searchGeneration = useRef(0);

  useEffect(() => {
    alive.current = true;
    if (heartRateSupported()) {
      bluetoothReady().then((ready) => { if (alive.current) setBluetoothOff(!ready); }).catch(() => undefined);
    }
    return () => {
      alive.current = false;
      releaseBelt(HOLDER);
      // Page quittée pendant une recherche : elle s'arrête.
      if (searchGeneration.current > 0) void stopBeltScan();
    };
  }, []);

  if (!heartRateSupported()) {
    return <p className="settings-block__intro">Sur l'application Android seulement.</p>;
  }

  /** Relit la liste et l'appareil actif, après un changement. */
  const reload = () => {
    setBelts(savedBelts());
    setActive(savedBelt());
  };

  const search = async () => {
    const mine = ++searchGeneration.current;
    setScanning(true);
    setError(null);
    setFound(null);
    setAdding(null);
    try {
      const list = await scanBelts();
      if (alive.current && searchGeneration.current === mine) {
        setFound(list);
        setBluetoothOff(false);
      }
    } catch (err) {
      if (alive.current && searchGeneration.current === mine) setError(`Recherche impossible : ${plainError(err, 'erreur inconnue')}.`);
    } finally {
      if (alive.current && searchGeneration.current === mine) setScanning(false);
    }
  };

  /** « Annuler » : la recherche s'arrête, ses résultats ne sont pas montrés. */
  const cancelSearch = () => {
    searchGeneration.current += 1;
    setScanning(false);
    setFound(null);
    void stopBeltScan();
  };

  /** Retient un appareil trouvé, dit ceinture ou montre ; il devient celui du prochain départ, sauf pendant un enregistrement. */
  const add = (next: FoundBelt, kind: HeartDevice) => {
    addSavedBelt({ address: next.address, name: next.name, kind, ...(next.random !== undefined && { random: next.random }) }, !busy);
    reload();
    setFound(null);
    setAdding(null);
  };

  const choose = (belt: HeartRateBelt) => {
    chooseSavedBelt(belt);
    reload();
  };

  const markAs = (belt: HeartRateBelt, kind: HeartDevice) => {
    markSavedBelt(belt.address, kind);
    reload();
  };

  const stopTest = () => {
    releaseBelt(HOLDER);
    setTesting(null);
  };

  const startTest = async (belt: HeartRateBelt) => {
    setError(null);
    // Un seul appareil à la fois : l'essai d'un autre rend d'abord le précédent.
    if (testing !== null) stopTest();
    try {
      const release = await holdBelt(HOLDER, belt);
      // Page quittée pendant la connexion : son nettoyage est déjà passé, la ceinture est rendue tout de suite.
      if (!alive.current) {
        release();
        return;
      }
      setTesting(belt.address);
      setBluetoothOff(false);
    } catch (err) {
      if (alive.current) setError(`Connexion impossible : ${plainError(err, 'erreur inconnue')}.`);
    }
  };

  const forget = (belt: HeartRateBelt) => {
    if (testing === belt.address) stopTest();
    forgetSavedBelt(belt.address);
    reload();
  };

  const recording = beltHeldBy(RECORDING_BELT_HOLDER);
  const held = heldBeltAddress();
  // L'état se lit sous l'appareil essayé, sinon sous celui que tient l'enregistrement, sinon sous celui du prochain départ.
  const statusAddress = testing ?? (recording ? held ?? active?.address : active?.address) ?? null;
  const labels = beltLabels(belts);
  const others = found ? found.filter((f) => !belts.some((b) => b.address === f.address)) : [];

  /** Ce que la dernière recherche dit d'un appareil retenu. */
  const searchMark = (belt: HeartRateBelt): string | null => {
    if (!found) return null;
    const mine = found.find((f) => f.address === belt.address);
    if (mine) return `trouvée, ${signalLabel(mine.rssi)}`;
    if (held === belt.address && state === 'connected') return "connectée, donc absente de la recherche : un appareil connecté ne s'annonce plus";
    return 'pas trouvée : est-elle portée ?';
  };

  return (
    <>
      <SettingRow label="Ceintures et montres" helpKey="capteurs:ceinture"
        help="Ceinture ou montre qui diffuse sa fréquence cardiaque en Bluetooth Smart, sans appairage ni application de sa marque : portez-la, électrodes humidifiées, puis « Ajouter », et dites si c'est une ceinture ou une montre. L'application s'en souvient de plusieurs et n'en lit qu'une à la fois, celle « utilisée au prochain départ » : « Utiliser » la change ici, « Changer » à la page Enregistrer. Elle est proposée à l'enregistrement des activités où « Ceinture cardio » est cochée. La session retient d'où vient sa FC, et un pic de quelques secondes lu au poignet n'y compte pas comme FC max.">
        {belts.length === 0 && <span className="settings-sports__mark">aucune</span>}
      </SettingRow>
      {belts.map((b, i) => {
        const isActive = active?.address === b.address;
        const usedByRecording = recording && held === b.address;
        const kind = beltKindOf(b);
        const mark = searchMark(b);
        const signal = found?.find((f) => f.address === b.address)?.rssi;
        return (
          <Fragment key={b.address}>
            <div className="settings-row settings-row--sub">
              <span className="settings-row__label">{labels[i]}</span>
              <div className="settings-sports__pair">
                {usedByRecording
                  ? <span className="settings-sports__mark">utilisée par l'enregistrement</span>
                  : isActive && <span className="settings-sports__mark">utilisée au prochain départ</span>}
                {mark && <span className="settings-sports__mark" title={signal === undefined ? undefined : `${signal} dBm`}>{mark}</span>}
                {!isActive && <Button size="s" disabled={busy} onClick={() => choose(b)}>Utiliser</Button>}
                <Button size="s" disabled={busy && testing !== b.address && held !== null && held !== b.address}
                  onClick={() => (testing === b.address ? stopTest() : void startTest(b))}>
                  {testing === b.address ? "Arrêter l'essai" : 'Essayer'}
                </Button>
                <Button size="s" disabled={busy} onClick={() => forget(b)}>Oublier</Button>
              </div>
            </div>
            <div className="settings-row settings-row--sub">
              <span className="settings-row__label">{kind === null ? 'Ceinture ou montre ?' : 'Type'}</span>
              <div className="settings-sports__pair">
                {KIND_CHOICES.map(({ value, label }) => (
                  <Button key={value} size="s" variant={kind === value ? 'primary' : 'secondary'} aria-pressed={kind === value} disabled={busy}
                    onClick={() => markAs(b, value)}>{label}</Button>
                ))}
              </div>
            </div>
            {statusAddress === b.address && (
              <SettingRow sub label="État" helpKey="capteurs:etat"
                help="Connectée par l'essai ou par un enregistrement ; une recherche dit aussi si chaque appareil retenu est à portée.">
                <BeltStatus state={state} bpm={live.bpm} offText={bluetoothOff ? 'Bluetooth éteint' : null} />
              </SettingRow>
            )}
          </Fragment>
        );
      })}
      <div className="settings-row settings-row--sub">
        <div className="settings-sports__pair">
          <Button size="s" disabled={scanning} onClick={() => void search()}>{scanning ? 'Recherche…' : 'Ajouter'}</Button>
          {scanning && <Button size="s" onClick={cancelSearch}>Annuler</Button>}
        </div>
      </div>
      {found && adding && (
        <div className="settings-row settings-row--sub">
          <span className="settings-row__label">{adding.name} : ceinture ou montre ?</span>
          <div className="settings-sports__pair">
            {KIND_CHOICES.map(({ value, label }) => (
              <Button key={value} size="s" variant="primary" onClick={() => add(adding, value)}>{label}</Button>
            ))}
            <Button size="s" onClick={() => setAdding(null)}>Annuler</Button>
          </div>
        </div>
      )}
      {found && !adding && (
        <div className="settings-row settings-row--sub">
          <span className="settings-row__label">À ajouter</span>
          <div className="settings-sports__pair">
            {others.length === 0
              ? <span className="settings-sports__mark">aucun nouvel appareil : est-il porté, et le Bluetooth allumé ?</span>
              : others.map((f) => (
                <Button size="s" key={f.address} title={`${f.rssi} dBm : l'ajouter`} onClick={() => setAdding(f)}>
                  {f.name} · {signalLabel(f.rssi)}
                </Button>
              ))}
          </div>
        </div>
      )}
      {error && <div className="ui-alert ui-alert--warning">{error}</div>}
    </>
  );
}

export default HeartRateBeltSettings;
