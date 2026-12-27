import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import mapDrawing from '../assets/accueil/carte-sorties.svg';
import { MAP_PATH } from '../core/parentPage';
import { useLibraryFields } from '../hooks/useSessionLibrary';
import { useVisibility } from '../hooks/useSportSettings';
import { OUTINGS_MAP_TITLE, outingsTotals, outingsTotalsText } from '../library/outingsView';
import { IconMap } from './icons';
import './OutingsMapTile.css';

/**
 * Tuile qui ouvre la carte des sorties (lot 345) : son nom, et combien de sorties et d'endroits elle montre, d'après les
 * fiches seules (aucun GPX lu, aucune trace gardée ouverte). Sans sortie, le nom seul. En bas du Profil depuis le 27/12.
 */
function OutingsMapTile() {
  const { sessions } = useLibraryFields('sessions');
  const { activities, isShown } = useVisibility();
  const count = useMemo(() => outingsTotalsText(outingsTotals(sessions, activities, isShown)), [sessions, activities, isShown]);
  return (
    <Link to={MAP_PATH} className="outings-tile">
      <IconMap size={29} className="outings-tile__icon" />
      <span className="outings-tile__text">
        <span className="outings-tile__name">{OUTINGS_MAP_TITLE}</span>
        {count && <span className="outings-tile__count num">{count}</span>}
      </span>
      <img className="outings-tile__drawing" src={mapDrawing} alt="" />
    </Link>
  );
}

export default OutingsMapTile;
