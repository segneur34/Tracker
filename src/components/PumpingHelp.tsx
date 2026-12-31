import type { PumpDetection } from '../core/pumping';

/**
 * Texte du « ? » de l'onglet « pumping », commun à la voile et au surf sur foil (`PumpingPanel`) : ce qui compte comme un
 * pumping, d'après les réglages du calcul (`detection`). `chest` : dit que le téléphone est fixé sur la poitrine (voile).
 */
export default function PumpingHelp({ detection, chest = false }: { detection: PumpDetection | null; chest?: boolean }) {
  return (
    <>
      Pumping : en vol seulement (onglet vols), compté par séries de coups mesurées par les capteurs du téléphone{chest ? ' fixé sur la poitrine' : ''} ;
      {detection
        ? <> une série ne compte que si ses coups suivent une cadence régulière, de {detection.cadenceMinPerMin} à {detection.cadenceMaxPerMin} coups
          par minute.</>
        : null}
      {' '}Un pumping est une de ces séries, d'au moins {detection?.minSeriesS} s : plus court, c'est une relance, qui ne compte pas. Une barre par pumping, classée au choix ; touchez-la pour ses courbes, de {detection?.curves.beforeS} s avant
      à {detection?.curves.afterS} s après, le cœur montant en retard sur l'effort. Vitesse gagnée : celle de la fin moins celle du début. Au
      téléphone, les 10 premiers du classement ; sur ordinateur, tous, et jusqu'à cinq se superposent.
    </>
  );
}
