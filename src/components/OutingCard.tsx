import type { CSSProperties, Ref } from 'react';
import { FAMILY_ACCENT } from '../core/activities';
import { timeOfDayShort, weekdayDayMonthYear } from '../core/calendar';
import { outingName, type TracedOuting } from '../library/outingsView';
import type { LibrarySession } from '../library/record';
import ActivityIcon from './ActivityIcon';
import { IconChevronRight, IconClose } from './icons';
import { rowStats } from './sessionRowStats';
import Button from './ui/Button';

/**
 * Fiche de la sortie touchée sur la carte des sorties (lot 345) : son nom, sa
 * date, ses chiffres, ceux de sa ligne en bibliothèque. Plusieurs traces sous
 * le doigt : deux flèches vont de l'une à l'autre. « Sorties semblables » y est
 * aussi : le clic droit et l'appui long (`OutingMenu`) ne se devinent pas.
 */
function OutingCard({ outing, index, count, onStep, onOpen, onSimilar, onClose, ref }: {
  outing: TracedOuting<LibrarySession>;
  /** Rang de la sortie parmi celles qui passent là, et leur nombre. */
  index: number;
  count: number;
  onStep: (step: 1 | -1) => void;
  onOpen: () => void;
  /** Absent : pas de bouton (voile, surf). */
  onSimilar?: () => void;
  onClose: () => void;
  ref?: Ref<HTMLElement>;
}) {
  const { session, activity, family, startMs } = outing;
  const name = outingName(outing);
  return (
    <section ref={ref} className="outing-card" aria-label={name} style={{ '--btn-accent': FAMILY_ACCENT[family] } as CSSProperties}>
      <header className="outing-card__head">
        <ActivityIcon activity={activity} size={20} className="outing-card__icon" />
        <h2 className="outing-card__name">{name}</h2>
        <button type="button" className="outing-card__close" aria-label="Fermer la fiche" onClick={onClose}><IconClose size={20} /></button>
      </header>
      <p className="outing-card__date">{weekdayDayMonthYear(startMs)} · {timeOfDayShort(startMs)}</p>
      <p className="outing-card__stats num">{rowStats(session, activity).join(' · ')}</p>
      {count > 1 && (
        <div className="outing-card__steps">
          <button type="button" className="outing-card__step outing-card__step--back" aria-label="Sortie précédente" onClick={() => onStep(-1)}>
            <IconChevronRight size={20} />
          </button>
          <span aria-live="polite">{index + 1} sur {count} sorties à cet endroit</span>
          <button type="button" className="outing-card__step" aria-label="Sortie suivante" onClick={() => onStep(1)}>
            <IconChevronRight size={20} />
          </button>
        </div>
      )}
      <Button variant="primary" block className="outing-card__open" onClick={onOpen}>Ouvrir la sortie</Button>
      {onSimilar && <Button block className="outing-card__similar" onClick={onSimilar}>Sorties semblables</Button>}
    </section>
  );
}

export default OutingCard;
