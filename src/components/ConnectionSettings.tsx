import type { Ref } from 'react';
import { wirelessAvailable } from '../platform/wirelessPhone';
import ComputerLinkCard from './ComputerLinkCard';
import HeartRateBeltSettings from './HeartRateBeltSettings';
import PhoneAppCard from './PhoneAppCard';
import WirelessPhoneCard from './WirelessPhoneCard';

/**
 * Contenu du bloc « Connexion » de Réglages (lot 250-6, d'après Gtracker) : ce qui relie Tracker à un autre appareil,
 * en parties séparées par un trait. Chaque partie ne se montre que là où elle existe : sur le programme Windows,
 * « Téléphone » (`WirelessPhoneCard`), « Application du téléphone » (`PhoneAppCard`, lot 249), puis « Ceintures et
 * montres » et sa phrase « Sur l'application Android seulement. » ; sur le téléphone, « Ordinateur »
 * (`ComputerLinkCard`), puis les ceintures (`HeartRateBeltSettings`), comme au lot 250-4 ; dans un navigateur, la seule
 * phrase des ceintures. `beltsRef` désigne la partie des ceintures, où mène `?bloc=capteurs`.
 */
function ConnectionSettings({ beltsRef }: { beltsRef?: Ref<HTMLDivElement> }) {
  const desktop = wirelessAvailable();
  return (
    <>
      <WirelessPhoneCard />
      <PhoneAppCard />
      <ComputerLinkCard />
      <div ref={beltsRef} className={desktop ? 'ui-stack-2' : undefined}>
        {desktop && <p className="ui-eyebrow ui-m-0">Ceintures et montres</p>}
        <HeartRateBeltSettings />
      </div>
    </>
  );
}

export default ConnectionSettings;
