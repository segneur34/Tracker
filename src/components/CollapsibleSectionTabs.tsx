import SectionTabs, { type SectionDefinition } from './SectionTabs';
import { IconChevronDown, IconChevronUp } from './icons';
import { tabsBulkAction } from '../core/analysisTabs';
import { STORAGE_KEYS } from '../core/storageKeys';
import { useStoredRecord } from '../hooks/useStoredRecord';

/**
 * Barre d'onglets d'une analyse, sous la carte : la première rangée porte
 * « général » (et « fractionné »), puis « avancé », qui déplie dessous les
 * autres onglets ; le refermer replie ces onglets et leurs panneaux, que le
 * module masque (`maskAdvancedTabs`) ; l'ouvrir ferme « général », le refermer
 * le rouvre (`useAnalysisTabs`). Une flèche en fin de rangée cache la
 * barre ; cachée, il ne reste qu'un bouton fin « onglets » qui la ramène et
 * disparaît. Seule la barre se cache : les panneaux ouverts restent.
 * Un seul état pour toutes les analyses, retenu sur l'appareil. Après la
 * flèche, « tout fermer » ferme chaque onglet ouvert, « général » compris ;
 * « avancé » reste comme il est (05/11). Sous 2 onglets ouverts il devient
 * « tout ouvrir » (vert) : « avancé » déplié, tous les onglets montrés ouverts (lot 227).
 */

const BAR_DEFAULTS = { cachee: false };

interface CollapsibleSectionTabsProps<K extends string> {
  /** Onglets montrés, dans l'ordre ; `primary` pour ceux de la première rangée. */
  sections: ReadonlyArray<SectionDefinition<K> & { primary?: true }>;
  open: Record<K, boolean>;
  onToggle: (key: K) => void;
  /** « tout fermer » (`useAnalysisTabs`). */
  onCloseAll: () => void;
  /** « tout ouvrir » (`useAnalysisTabs`). */
  onOpenAll: () => void;
  /** Rangée « avancé » dépliée (`useAnalysisTabs`). */
  advancedOpen: boolean;
  onToggleAdvanced: () => void;
  accent?: string;
}

function CollapsibleSectionTabs<K extends string>({ sections, open, onToggle, onCloseAll, onOpenAll, advancedOpen, onToggleAdvanced, accent }: CollapsibleSectionTabsProps<K>) {
  const { value, update } = useStoredRecord(STORAGE_KEYS.sections,'analyses-barre', BAR_DEFAULTS);

  if (value.cachee) {
    return (
      <button type="button" className="an-tabs-reveal" onClick={() => update({ cachee: false })} aria-label="Montrer les onglets">
        onglets <IconChevronDown size={14} />
      </button>
    );
  }
  const primary = sections.filter((s) => s.primary === true);
  const advanced = sections.filter((s) => s.primary !== true);
  const openCount = sections.filter((s) => open[s.key]).length;
  const bulk = tabsBulkAction(openCount);
  return (
    <div className="an-tabs">
      <SectionTabs sections={primary} open={open} onToggle={onToggle} accent={accent}
        trailing={(
          <>
            {advanced.length > 0 && (
              <button type="button" className="ui-tab an-tabs-advanced-toggle" onClick={onToggleAdvanced} aria-expanded={advancedOpen}
                title={advancedOpen ? 'Replier les onglets avancés et leurs panneaux' : 'Montrer les onglets avancés'}>
                avancé {advancedOpen ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
              </button>
            )}
            <button type="button" className="an-tabs-hide" onClick={() => update({ cachee: true })}
              aria-label="Cacher les onglets" title="Cacher les onglets">
              <IconChevronUp size={16} />
            </button>
            {bulk === 'close' ? (
              <button type="button" className="an-tabs-close-all" onClick={onCloseAll} title="Fermer tous les onglets ouverts">
                tout fermer
              </button>
            ) : (
              <button type="button" className="an-tabs-close-all an-tabs-open-all" onClick={onOpenAll} title="Ouvrir tous les onglets">
                tout ouvrir
              </button>
            )}
          </>
        )} />
      {advancedOpen && advanced.length > 0 && (
        <SectionTabs sections={advanced} open={open} onToggle={onToggle} accent={accent} className="an-tabs-advanced" />
      )}
    </div>
  );
}

export default CollapsibleSectionTabs;
