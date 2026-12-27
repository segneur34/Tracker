import { Link } from 'react-router-dom';
import mapDrawing from '../assets/accueil/carte-activites.svg';
import { MAP_PATH } from '../core/parentPage';
import { OUTINGS_MAP_TITLE } from '../library/outingsView';
import './OutingsMapTile.css';

/**
 * Tuile qui ouvre la carte des sorties, en bas du Profil : un dessin de carte bord à bord et le nom seul, dans une
 * étiquette (lot 380).
 */
function OutingsMapTile() {
  return (
    <Link to={MAP_PATH} className="outings-tile">
      <img className="outings-tile__drawing" src={mapDrawing} alt="" />
      <span className="outings-tile__name">{OUTINGS_MAP_TITLE}</span>
    </Link>
  );
}

export default OutingsMapTile;
