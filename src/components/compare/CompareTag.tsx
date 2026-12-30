import type { CompareOuting } from '../../library/compareView';

/** Étiquette d'un entraînement parmi les sorties comparées. */
const CompareTag = ({ tag }: { tag: NonNullable<CompareOuting['tag']> }) => <span className="compare-tag">{tag}</span>;

export default CompareTag;
