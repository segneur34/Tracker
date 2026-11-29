import { SLOW_COLOR, gradientBlackAt } from '../core/speedGradient';
import { useAppliedTheme } from '../hooks/useTheme';
import { GradientScale } from './SpeedGradientLegend';
import './SpeedGradientLegend.css';
import Button from './ui/Button';
import Swatch from './ui/Swatch';

/**
 * Légende de la pente sous un profil d'altitude : l'échelle de couleur (gris
 * sous la borne basse, puis un seul cadre du bleu au rouge de la borne haute,
 * au violet et au noir, blanc cassé la nuit comme sur le graphe, valeurs posées
 * dessous à leur place : `GradientScale`) et « Voir sur la carte »,
 * qui colore la trace par la pente. `label` dit ce que le profil montre.
 */
export default function GradeLegendRow({ label, gradeRange, onMap, onToggleMap }: {
  label: string;
  /** Bornes de la pente, en fraction (0,05 pour 5 %). */
  gradeRange: { min: number; max: number };
  onMap: boolean;
  onToggleMap: () => void;
}) {
  const night = useAppliedTheme().theme === 'dark';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', color: 'var(--muted)', fontSize: 'var(--text-xs)', marginTop: '6px', flexShrink: 0 }}>
      <span>{label}</span>
      {gradeRange.min > 0 && (
        <>
          <Swatch color={SLOW_COLOR} />
          <span>sous {Math.round(gradeRange.min * 100)} %,</span>
        </>
      )}
      <GradientScale
        low={`${Math.round(gradeRange.min * 100)} %`}
        high={`${Math.round(gradeRange.max * 100)} %`}
        end={`${Math.round(gradientBlackAt(gradeRange.min, gradeRange.max) * 100)} %`}
        night={night}
        className="gradient-scale--row"
      />
      <Button size="s" aria-pressed={onMap} onClick={onToggleMap} className="ui-ml-auto">
        {onMap ? 'Masquer de la carte' : 'Voir sur la carte'}
      </Button>
    </div>
  );
}
