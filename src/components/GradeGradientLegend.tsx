import { SLOW_COLOR, gradientBlackAt } from '../core/speedGradient';
import type { GradeRange } from '../land/grade';
import { GradientScale } from './SpeedGradientLegend';
import './SpeedGradientLegend.css';

/**
 * Légende de la trace colorée par la pente (« Voir sur la carte » sous le
 * graphe d'altitude), posée sur la carte comme celle de la vitesse
 * (`SpeedGradientLegend`), dont elle reprend le gabarit : la pastille grise si
 * la borne basse est au-dessus de zéro, puis l'échelle de la raideur en un seul
 * cadre (`GradientScale`), montée ou descente confondues : bornes basse et
 * haute, et pente du noir au bout. Les bornes se règlent par activité dans Réglages.
 */
function GradeGradientLegend({ range }: { range: GradeRange }) {
  const low = Math.round(range.min * 100);
  const high = Math.round(range.max * 100);
  const black = Math.round(gradientBlackAt(range.min, range.max) * 100);
  const description = `Couleur de la trace selon la pente, montée ou descente${low > 0 ? ` (gris : sous ${low} %)` : ''}, du bleu au rouge de ${low} à ${high} %, puis violet, et noir dès ${black} %`;

  return (
    <div className="speed-legend" role="img" title={description} aria-label={description}>
      {low > 0 && <span className="speed-legend__slow" style={{ backgroundColor: SLOW_COLOR }} />}
      <GradientScale low={String(low)} high={String(high)} end={String(black)} className="speed-legend__scale" />
      <span>% pente</span>
    </div>
  );
}

export default GradeGradientLegend;
