import { useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import mapDrawing from '../assets/accueil/carte-activites.svg';
import { FAMILY_SHADES } from '../core/activities';
import { createHeldCache } from '../core/heldCache';
import { MAP_PATH } from '../core/parentPage';
import type { ShareView } from '../core/shareImage';
import { OUTINGS_MAP_TITLE } from '../library/outingsView';
import { profileMapPreviewKey } from '../library/previewImages';
import { previewImageStore } from '../library/previewImageStore';
import {
  profileMapImageKey, profileMapImageSize, profileMapView, runPositions, type ProfileMapFrame, type ProfileMapFrames, type ProfileMapShape,
} from '../library/profileMap';
import { TrackPreviewCredit } from './TrackPreviewFrame';
import {
  useFramedImage, type KeptTrackPreview, type PreviewFraming, type TrackPreviewFrameParts, type TrackPreviewPaint,
} from './useTrackPreviewImage';
import './OutingsMapTile.css';

/** Traces de 2,4 px cernées de blanc, sur un fond pâli : la maquette choisie le 31/12. */
const MAP_STYLE = {
  lineWidthPx: 2.4,
  halo: { color: 'rgb(255 255 255 / 0.75)', width: 4.6 },
  tileFilter: 'saturate(0.8) contrast(0.7) brightness(1.17)',
} as const;

const framingOf = (shape: ProfileMapShape): PreviewFraming<ProfileMapFrame> => ({
  size: ({ width, height }) => profileMapImageSize(shape, width, height),
  view: ({ zone }, width, height) => profileMapView(zone, width, height),
  style: MAP_STYLE,
  retry: true,
});

const FRAMINGS: Record<ProfileMapShape, PreviewFraming<ProfileMapFrame>> = { debout: framingOf('debout'), couchee: framingOf('couchee') };

/** Images déjà dessinées, en mémoire le temps du lancement. */
const images = createHeldCache<string>(4, (url) => URL.revokeObjectURL(url));

const imageKey = (parts: TrackPreviewFrameParts, frame: ProfileMapFrame): string => profileMapImageKey(frame, parts);

/** Traces à la couleur de leur famille, comme sur la carte des activités ; la plus représentative par-dessus. */
const paint = (_view: ShareView, { tracks }: ProfileMapFrame): TrackPreviewPaint => ({
  segments: [...tracks].reverse().flatMap(({ family, runs }) => runs.map((run) => ({ positions: runPositions(run), color: FAMILY_SHADES[family][0] }))),
});

/**
 * Vraie carte, en image fixe (`useFramedImage`) : elle remplit le cadre, centrée et rognée. Le Profil est la page
 * d'ouverture : pas de Leaflet ici, et le doigt qui fait défiler la page n'attrape pas de carte.
 */
function MapImage({ shape, map }: { shape: ProfileMapShape; map: ProfileMapFrame }) {
  const frame = useRef<HTMLDivElement>(null);
  const kept = useMemo<KeptTrackPreview<ProfileMapFrame>>(() => {
    const owner = profileMapPreviewKey(shape);
    return {
      read: (key) => previewImageStore.stored(owner, key),
      write: (key, png) => void previewImageStore.keep(owner, key, png, null),
    };
  }, [shape]);
  const { image } = useFramedImage(frame, { source: map, framing: FRAMINGS[shape], cache: images, imageKey, paint, kept });
  return (
    <div ref={frame} className="outings-tile__map">
      {image && <img className="outings-tile__drawing" src={image} alt="" draggable={false} />}
      <TrackPreviewCredit />
    </div>
  );
}

/**
 * Tuile qui ouvre la carte des sorties, d'un bord à l'autre, avec le nom seul dans une étiquette (lot 380). Une vraie carte
 * et quelques sorties (élément 381), debout contre le bord gauche sur ordinateur, sinon couchée en bas du Profil ; tant
 * qu'il n'y en a pas (`map` `null` : jamais calculée, aucune trace, thème économe), le dessin d'une carte.
 */
function OutingsMapTile({ map, shape }: { map: ProfileMapFrames | null; shape: ProfileMapShape }) {
  return (
    <Link to={MAP_PATH} className={`outings-tile${map ? ' outings-tile--map' : ''}`} aria-label={map ? OUTINGS_MAP_TITLE : undefined}>
      {map ? <MapImage key={shape} shape={shape} map={map[shape]} /> : <img className="outings-tile__drawing" src={mapDrawing} alt="" />}
      <span className="outings-tile__name">{OUTINGS_MAP_TITLE}</span>
    </Link>
  );
}

export default OutingsMapTile;
