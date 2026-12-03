import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HelpText, HelpToggle } from './Help';
import SportLevelDetail, { LevelTextView, PartBar } from './SportLevelDetail';
import { IconChevronRight } from './icons';
import type { SportLevelView } from '../hooks/useSportLevel';
import { weightText } from '../library/levelDetail';
import { LEVEL_PART_LABEL, LEVEL_RULES, type LevelPart, type LevelPartId } from '../library/sportLevel';
import './SportLevelLine.css';

/**
 * Ligne « Niveau » du Profil (lot 230, présentation B de l'étude) : premier
 * cadre de la page, entre l'en-tête et la période, que la racine entoure.
 * Repliée, une ligne de hauteur constante (dans tous les états : lecture de la
 * mémoire, profil incomplet, note) : le chiffre, le palier et l'échelle des six
 * paliers. Dépliée, une carte touchable par part (sa note en barre, son poids
 * effectif, sa preuve ou ce qui la donnerait, « Détail › »), qui ouvre son
 * détail dans une fenêtre (`SportLevelDetail`, lot 258c), puis l'encadré du
 * palier suivant et la phrase du plafond. Repliée à chaque visite du Profil
 * (lot 263), jamais retenue.
 */

const HELP_KEY = 'profil:niveau';
const BODY_ID = 'profile-level-body';

/** Une part dépliée, toute la carte est le bouton de son détail : nom, note et « Détail › », barre, poids, preuve ou invite. */
function LevelPartCard({ part, onOpen }: { part: LevelPart; onOpen: (id: LevelPartId) => void }) {
  const present = part.points !== null;
  return (
    <button type="button" className={`profile-level__part${present ? '' : ' profile-level__part--absent'}`} aria-haspopup="dialog" onClick={() => onOpen(part.id)}>
      <span className="profile-level__part-name">{LEVEL_PART_LABEL[part.id]}</span>
      <span className="profile-level__part-points num">{present ? Math.round(part.points!) : '—'}</span>
      <span className="profile-level__go" aria-hidden="true">Détail<IconChevronRight size={14} /></span>
      <PartBar points={part.points} className="profile-level__bar" />
      <span className="profile-level__weight">{present ? `compte pour ${weightText(part.weight)}` : 'pas comptée'}</span>
      <span className="profile-level__proof">{present && part.proof ? <LevelTextView text={part.proof} /> : part.missingHint}</span>
    </button>
  );
}

export default function SportLevelLine({ level, loading }: {
  /** La note, `null` sans année de naissance ou sans sexe. */
  level: SportLevelView | null;
  /** Mémoire en cours de lecture : ni note ni invite. */
  loading: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [detail, setDetail] = useState<LevelPartId | null>(null);
  const next = level?.pistes.nextPalier ?? null;
  const note = !loading && level ? level.note : null;
  const caption = loading
    ? 'Lecture de la mémoire…'
    : !level
      ? 'Profil à compléter'
      : level.palier?.label ?? 'Pas encore de session';
  const palierIndex = !loading && level?.palier ? LEVEL_RULES.paliers.indexOf(level.palier) : -1;
  const forme = level?.parts.find((p) => p.id === 'forme');

  return (
    <section className="profile-level" aria-label="Niveau sportif">
      <div className="profile-level__row">
        <button type="button" className="profile-level__toggle" aria-expanded={expanded} aria-controls={BODY_ID} onClick={() => setExpanded((v) => !v)}>
          <span className="ui-eyebrow profile-level__eyebrow">Niveau</span>
          <span className="profile-level__note num">{note ?? '—'}</span>
          <span className="profile-level__palier">
            <span className="profile-level__caption">{caption}</span>
            <span className="profile-level__scale" aria-hidden="true">
              {LEVEL_RULES.paliers.map((p, k) => (
                <span key={p.label} className={`profile-level__step${k <= palierIndex ? ' is-on' : ''}${k === palierIndex ? ' is-current' : ''}`} />
              ))}
            </span>
          </span>
          <IconChevronRight size={16} className="profile-level__chevron" />
        </button>
        <HelpToggle helpKey={HELP_KEY} label="Niveau sportif" />
      </div>
      <HelpText helpKey={HELP_KEY} note>
        Ta note va de 0 à 100 et compare ce que tu fais aux repères des gens de ton âge. Les efforts comptent ton temps
        de sport des 6 dernières semaines, une minute intense valant deux minutes tranquilles. La régularité regarde si
        tu bouges au moins 3 jours par semaine, sur 12 semaines. La forme te situe parmi les gens de ton âge et de ton
        sexe, d'après ta VO2 max de course, une sortie vélo ou ta FC de repos. La VO2 max vient d'un test récent s'il y
        en a un ; sinon de ta FC et de ta vitesse, pente comprise, sur les minutes d'allure régulière avec la ceinture
        de tes sorties des 3 derniers mois, au fractionné à pied dans les répétitions d'au moins 3 min (il faut ta FC
        max et ta FC de repos dans Réglages › Pratiquant) ; sinon de ton meilleur effort ramené au plat (5 km, 10 km, 6,
        12 ou 20 min). La forme dépliée dit laquelle a servi. Une
        part sans mesure n'est pas comptée, elle n'est jamais mise à zéro.
      </HelpText>
      {expanded && (
        <div className="profile-level__body" id={BODY_ID}>
          {loading ? (
            <p className="ui-hint">Lecture de la mémoire…</p>
          ) : !level ? (
            <p className="ui-hint">
              Renseigne ton année de naissance et ton sexe dans <Link to="/parametres">Réglages › Pratiquant</Link> pour
              avoir ta note.
            </p>
          ) : (
            <>
              <p className="ui-hint">
                Face aux repères de ton âge, sur des fenêtres fixes, quelle que soit la période choisie plus bas.
                {' '}<strong>Touche une part</strong> pour son détail et des pistes.
              </p>
              <div className="profile-level__parts">
                {level.parts.map((part) => <LevelPartCard key={part.id} part={part} onOpen={setDetail} />)}
              </div>
              {next && <p className="profile-level__next"><LevelTextView text={next.text} /></p>}
              {forme?.points === null && (
                <p className="ui-hint">Sans forme mesurée, la note s'arrête à {LEVEL_RULES.capWithoutForme}.</p>
              )}
              {level.uncounted.length > 0 && (
                <p className="ui-hint">
                  {level.uncounted.length === 1 ? 'Une session n\'est pas comptée' : `${level.uncounted.length} sessions ne sont pas comptées`} :
                  {' '}les tests de FC de repos et de nuit ne sont pas des efforts.
                </p>
              )}
            </>
          )}
        </div>
      )}
      {detail && level && <SportLevelDetail level={level} partId={detail} onClose={() => setDetail(null)} />}
    </section>
  );
}
