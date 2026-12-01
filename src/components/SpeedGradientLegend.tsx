import { GRADIENT_HIGH_SHARE, SLOW_COLOR, gradientBlackAt, gradientScaleCss, type SpeedRangeMs } from '../core/speedGradient';
import { formatSpeedValue, speedUnitLabel, toDisplaySpeed, type DistanceUnit, type SpeedUnit } from '../core/units';
import './SpeedGradientLegend.css';

/**
 * Légende du dégradé de couleur de la trace, en une ligne compacte posée sur
 * la carte, à gauche de la mention OSM (`AnalysisMap`) : la pastille grise,
 * puis un seul cadre du bleu au rouge, au violet et au noir (`GradientScale`),
 * avec dessous la borne basse, la borne haute sous le rouge et la vitesse du
 * noir au bout, puis l'unité. Ce que dit le gris
 * (`slowLabel`) passe dans le titre, lu au survol et par un lecteur d'écran.
 * En lecture seule : les bornes se règlent dans l'onglet réglages du module
 * (`SpeedRangeEditor`). Partagée par les modules : seuls l'unité, les bornes
 * et le libellé du gris changent.
 */

/**
 * Échelle de couleur en un seul cadre (lot 275), partagée par les légendes de
 * vitesse et de pente : le dégradé du bleu au noir, positions proportionnelles
 * aux valeurs, un trait sur la barre au rouge de la borne haute, et dessous la
 * borne basse au début, la borne haute centrée sous ce trait, la valeur du
 * noir au bout. `className` règle la largeur de la barre.
 */
export function GradientScale({ low, high, end, className }: {
  low: string;
  high: string;
  end: string;
  className?: string;
}) {
  return (
    <span className={`gradient-scale${className ? ` ${className}` : ''}`}>
      <span className="gradient-scale__bar" style={{ background: gradientScaleCss() }}>
        <span className="gradient-scale__tick" style={{ left: `${GRADIENT_HIGH_SHARE * 100}%` }} />
      </span>
      <span className="gradient-scale__marks">
        <span className="num gradient-scale__low">{low}</span>
        <span className="num gradient-scale__high" style={{ left: `${GRADIENT_HIGH_SHARE * 100}%` }}>{high}</span>
        <span className="num gradient-scale__end">{end}</span>
      </span>
    </span>
  );
}

interface SpeedGradientLegendProps {
  /** Unité d'affichage des bornes. */
  unit: SpeedUnit;
  /** Unité de distance de l'activité : une allure se lit au kilomètre ou au mille (km par défaut). */
  distanceUnit?: DistanceUnit;
  /** Bornes en vigueur, en m/s. */
  range: SpeedRangeMs;
  /** Ce que représente le gris sous la borne basse : « marche », « sous le seuil »… */
  slowLabel: string;
}

function SpeedGradientLegend({ unit, distanceUnit = 'km', range, slowLabel }: SpeedGradientLegendProps) {
  const low = formatSpeedValue(toDisplaySpeed(range.minMs, unit, distanceUnit), unit);
  const high = formatSpeedValue(toDisplaySpeed(range.maxMs, unit, distanceUnit), unit);
  const black = formatSpeedValue(toDisplaySpeed(gradientBlackAt(range.minMs, range.maxMs), unit, distanceUnit), unit);
  const label = speedUnitLabel(unit, distanceUnit);
  const description = `Couleur de la trace (gris : ${slowLabel}), du bleu au rouge de ${low} à ${high} ${label}, puis violet, et noir dès ${black} ${label}`;

  return (
    <div className="speed-legend" role="img" title={description} aria-label={description}>
      <span className="speed-legend__slow" style={{ backgroundColor: SLOW_COLOR }} />
      <GradientScale low={low} high={high} end={black} className="speed-legend__scale" />
      <span>{label}</span>
    </div>
  );
}

export default SpeedGradientLegend;
