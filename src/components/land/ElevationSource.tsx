import type { TerrainElevationStatus, useTerrainElevation } from '../../hooks/useTerrainElevation';
import Button from '../ui/Button';

/** Ligne sous le graphe d'altitude : d'où vient l'altitude affichée. */
const elevationSourceText = (status: TerrainElevationStatus, stepM: number, error: string | null): string => {
  switch (status) {
    case 'ready':
      return `Altitude du terrain, un point tous les ${stepM} m (RGE ALTI). Source : IGN.`;
    case 'searching':
      return 'Altitude du GPS, en attendant celle de l\'IGN…';
    case 'outside':
      return 'Altitude du GPS : la trace est hors de la couverture de l\'IGN.';
    case 'error':
      return `Altitude du GPS. ${error ?? ''}`;
    case 'off':
      return 'Altitude enregistrée par le GPS (choisie dans les réglages de la session).';
  }
};

/** D'où vient l'altitude affichée, et « Réessayer » si celle de l'IGN n'est pas venue. */
export default function ElevationSource({ terrain: terrainElevation }: { terrain: ReturnType<typeof useTerrainElevation> }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', color: terrainElevation.status === 'error' ? 'var(--danger)' : 'var(--muted)', fontSize: 'var(--text-xs)', marginTop: '6px', flexShrink: 0 }}>
      <span>{elevationSourceText(terrainElevation.status, terrainElevation.stepM, terrainElevation.error)}</span>
      {terrainElevation.status === 'error' && <Button size="s" onClick={terrainElevation.retry}>Réessayer</Button>}
    </div>
  );
}
