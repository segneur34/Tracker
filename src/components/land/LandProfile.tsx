import type { XRange } from '../../core/chartZoom';
import type { GradientStop } from '../../core/speedGradient';
import type { ChartZoomSource } from '../../hooks/useChartZoom';
import type { Readout } from '../ChartReadout';
import ElevationProfileMini, { type ElevationProfileRow } from '../ElevationProfileMini';
import ZoomView from '../ZoomView';

/** Profil d'altitude de « général », dans son panneau ou sous la carte en plein écran (`gradientId` les distingue) ; il suit son zoom lui-même. */
export default function LandProfile({ zoom, rowsAt, stopsAt, gradientId, distanceSymbol, readAt, onShowOnMap }: {
  zoom: ChartZoomSource;
  /** Lignes et dégradé de pente d'une plage. */
  rowsAt: (view: XRange | null) => ElevationProfileRow[];
  stopsAt: (view: XRange | null) => GradientStop[];
  gradientId: string;
  distanceSymbol: string;
  /** Lecture de l'altitude au point survolé, dans la plage zoomée. */
  readAt: (view: XRange | null) => (index: number) => Readout | null;
  onShowOnMap: () => void;
}) {
  return (
    <ZoomView zoom={zoom}>
      {(z) => {
        const rows = rowsAt(z.view);
        return rows.length > 1 ? (
          <ElevationProfileMini rows={rows} stops={stopsAt(z.view)} gradientId={gradientId} distanceSymbol={distanceSymbol}
            zoom={z} read={readAt(z.view)}
            onShowOnMap={onShowOnMap} />
        ) : null;
      }}
    </ZoomView>
  );
}
