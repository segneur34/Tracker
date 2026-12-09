import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import Dialog from '../components/ui/Dialog';
import SegmentedControl from '../components/ui/SegmentedControl';
import { FAMILY_ACCENT, FAMILY_LABEL, activitiesOfFamily, activityFamily, type Activity } from '../core/activities';
import { SPORT_FAMILIES, type SportFamily } from '../core/sportProfiles';
import { useGearGroups, useVisibility } from '../hooks/useSportSettings';
import { useThemedShade } from '../hooks/useTheme';
import {
  STATS_PERIODS, gearFilterItems, gearFilterRows, gearItemName, gearParamOf, inBounds, normalizeStatsChoice, readGearParam, statsPeriodBounds, withGearPick,
  type GearFilterItem, type GearFilterRow, type GearSelection, type StatSession, type StatsChoice, type StatsPeriod,
} from '../library/stats';

interface ChoiceItem<K extends string> {
  key: K;
  label: string;
  /** Couleur d'activité : une pastille ronde devant le libellé. */
  color?: string;
  /** Fond du choix allumé, s'il n'est pas celui du conteneur (`--tab-accent`) : la couleur de chaque famille. */
  accent?: string;
}

/**
 * Choix exclusif en gros boutons `.ui-tab` qui passent à la ligne, jamais en rangée qui défile (d'après
 * `ChoiceButtons` de Gtracker, sans son apparence) : le choix allumé prend `--tab-accent`, les flèches du clavier
 * vont d'un choix à l'autre.
 */
function ChoiceTabs<K extends string>({ label, items, value, onChange }: {
  label: string;
  items: ChoiceItem<K>[];
  value: K;
  onChange: (key: K) => void;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = items.findIndex((it) => it.key === value);
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1)
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(0, i - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? items.length - 1
      : null;
    if (next === null || items.length === 0) return;
    e.preventDefault();
    rowRef.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
    if (items[next].key !== value) onChange(items[next].key);
  };
  return (
    <div ref={rowRef} className="stats-choices" role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {items.map((item, i) => {
        const checked = item.key === value;
        // Sans choix coché, le premier reste atteignable à la tabulation.
        const focusable = checked || (i === 0 && !items.some((it) => it.key === value));
        return (
          <button key={item.key} type="button" role="radio" aria-checked={checked} tabIndex={focusable ? 0 : -1} className="ui-tab"
            style={item.accent !== undefined ? ({ '--tab-accent': item.accent } as CSSProperties) : undefined}
            onClick={() => onChange(item.key)}>
            {item.color !== undefined && <i className="ui-swatch" style={{ background: item.color }} aria-hidden />}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Matériel, un bouton glissant par groupe, son nom au-dessus : dans la fenêtre « Sélection » et, pour passer d'une
 * pièce à l'autre d'un toucher, sur la page même (demande du 08/12) ; glissant et non en gros boutons (décision du
 * 05/11, redite le 09/12 : « trop gros »). `onChange` reçoit le nouveau paramètre
 * d'adresse (`gearParamOf`), `null` pour tout le matériel.
 */
export function StatsGearRows({ rows, selection, items, onChange }: {
  rows: readonly GearFilterRow[];
  selection: GearSelection;
  items: readonly GearFilterItem[];
  onChange: (gear: string | null) => void;
}) {
  return rows.map((row) => (
    <div key={row.groupId} className="stats-gear">
      <span className="stats-gear__label">{row.groupName}</span>
      <SegmentedControl label={`Matériel : ${row.groupName}`}
        items={[{ key: '', label: 'Tous' }, ...row.items.map((it) => ({ key: it.key, label: gearItemName(it) }))]}
        value={selection.find((it) => it.groupId === row.groupId)?.key ?? ''}
        onChange={(key) => onChange(gearParamOf(withGearPick(selection, row.groupId, row.items.find((it) => it.key === key) ?? null, items)))} />
    </div>
  ));
}

/**
 * Fenêtre « Sélection » des Statistiques (lot 251, d'après Gtracker) : famille, activité (avec sa pastille),
 * période en gros boutons qui passent à la ligne (le matériel par groupe en boutons glissants, `StatsGearRows`), à la couleur de la famille du brouillon
 * (gris neutre pour « Tout »). Elle travaille sur un brouillon du choix en cours ; « Valider » le rend d'un coup
 * (`onApply`), le reste (Annuler, ×, le fond, Échap, le retour d'Android) ferme sans rien changer. Changer de
 * famille ou d'activité remet le matériel à « Tous » ; le matériel proposé est celui de l'activité du brouillon,
 * porté par ses sessions sur la période du brouillon.
 *
 * `all` : les sessions de la page (celles d'une famille cachée ouverte par son adresse comprises), `activityById`
 * leurs activités, celles de base sans activité créée comprises.
 */
function StatsSelectionDialog({ initial, all, activityById, nowMs, onApply, onClose }: {
  initial: StatsChoice;
  all: readonly StatSession[];
  activityById: ReadonlyMap<string, Activity>;
  nowMs: number;
  onApply: (choice: StatsChoice) => void;
  onClose: () => void;
}) {
  const { activities, families, isShown } = useVisibility();
  const shade = useThemedShade();
  const [draft, setDraft] = useState<StatsChoice>(() => normalizeStatsChoice(initial));
  const patch = (next: Partial<StatsChoice>) => setDraft((d) => normalizeStatsChoice({ ...d, ...next }));

  // Les familles visibles, et celle ouverte par l'adresse, chacune à sa couleur.
  const familyItems: ChoiceItem<SportFamily | 'tout'>[] = [
    { key: 'tout', label: 'Tout', accent: 'var(--neutral-accent)' },
    ...SPORT_FAMILIES.filter((f) => families.includes(f) || f === initial.family).map((f) => ({ key: f, label: FAMILY_LABEL[f], accent: FAMILY_ACCENT[f] })),
  ];

  // Toutes les activités visibles de la famille du brouillon, avec ou sans session, et celles de base qui en ont.
  const draftFamily = draft.family;
  const activityItems = useMemo((): ChoiceItem<string>[] => {
    if (draftFamily === null) return [];
    const familyHidden = !families.includes(draftFamily);
    const withSessions = new Set(all.filter((s) => s.family === draftFamily).map((s) => s.activityId));
    const listed = activitiesOfFamily(activities, draftFamily)
      .filter((a) => isShown(a) || familyHidden || withSessions.has(a.id) || a.id === initial.activityId);
    const extra = [...withSessions].filter((id) => !listed.some((a) => a.id === id)).flatMap((id) => activityById.get(id) ?? []);
    return [...listed, ...extra].map((a) => ({ key: a.id, label: a.name, color: shade(a.color) }));
  }, [draftFamily, families, all, activities, isShown, initial.activityId, activityById, shade]);

  const candidate = draft.activityId !== null ? activityById.get(draft.activityId) : undefined;
  const draftActivity: Activity | null = candidate && draftFamily !== null && activityFamily(candidate) === draftFamily ? candidate : null;

  // Matériel de l'activité du brouillon : les pièces hors liste prises sur toutes les périodes, comme sur la page ;
  // les lignes, les groupes dont une session de la période du brouillon porte une pièce.
  const gearGroups = useGearGroups(draftActivity);
  const ofDraftActivity = useMemo(
    () => (draftActivity === null ? [] : all.filter((s) => s.activityId === draftActivity.id)),
    [draftActivity, all]
  );
  const gearCatalog = useMemo(() => gearGroups ?? [], [gearGroups]);
  const gearItems = useMemo(() => gearFilterItems(gearCatalog, gearGroups !== null ? ofDraftActivity : []), [gearCatalog, gearGroups, ofDraftActivity]);
  const gearSelection = useMemo(() => readGearParam(draft.gear, gearItems), [draft.gear, gearItems]);
  const bounds = useMemo(() => statsPeriodBounds(draft.period, nowMs), [draft.period, nowMs]);
  const gearRows = useMemo(
    () => (draftActivity === null ? [] : gearFilterRows(gearItems, ofDraftActivity.filter((s) => inBounds(s.startMs, bounds)), gearSelection, gearCatalog)),
    [draftActivity, gearItems, ofDraftActivity, bounds, gearSelection, gearCatalog]
  );

  /** Couleur des choix allumés et de « Valider » : la famille du brouillon, sinon le gris neutre. */
  const accent = draftFamily !== null ? FAMILY_ACCENT[draftFamily] : 'var(--neutral-accent)';

  return (
    <Dialog title="Sélection" onClose={onClose} className="stats-selection">
      <div className="stats-selection__content" style={{ '--tab-accent': accent, '--btn-accent': accent } as CSSProperties}>
        <div className="stats-selection__body">
          <section className="stats-selection__block">
            <span className="ui-eyebrow">Famille</span>
            <ChoiceTabs label="Famille" items={familyItems} value={draftFamily ?? 'tout'}
              onChange={(key) => patch({ family: key === 'tout' ? null : key, activityId: null, gear: null })} />
          </section>
          {draftFamily !== null && activityItems.length > 0 && (
            <section className="stats-selection__block">
              <span className="ui-eyebrow">Activité</span>
              <ChoiceTabs label="Activité" items={[{ key: '', label: 'Toutes' }, ...activityItems]} value={draftActivity?.id ?? ''}
                onChange={(key) => patch({ activityId: key === '' ? null : key, gear: null })} />
            </section>
          )}
          <section className="stats-selection__block">
            <span className="ui-eyebrow">Période</span>
            <ChoiceTabs label="Période" items={STATS_PERIODS.map((p) => ({ key: p.id, label: p.label }))} value={draft.period}
              onChange={(key: StatsPeriod) => patch({ period: key })} />
          </section>
          {/* Toujours là (DECISIONS §10) : sans activité ou sans liste, une phrase dit comment l'obtenir. */}
          <section className="stats-selection__block">
            <span className="ui-eyebrow">Matériel</span>
            {draftActivity === null
              ? <p className="ui-hint">Choisissez une activité pour trier par matériel.</p>
              : gearGroups === null
                ? <p className="ui-hint">{draftActivity.name} n'a pas de liste de matériel : cochez « Créer liste matériel » sur sa carte de Réglages.</p>
                : gearRows.length === 0
                  ? <p className="ui-hint">Aucun matériel sur les sessions de cette période.</p>
                  : <StatsGearRows rows={gearRows} selection={gearSelection} items={gearItems} onChange={(gear) => patch({ gear })} />}
          </section>
        </div>
        <div className="stats-selection__foot">
          <button type="button" className="ui-btn ui-btn--secondary" onClick={onClose}>Annuler</button>
          <button type="button" className="ui-btn ui-btn--primary" onClick={() => onApply(normalizeStatsChoice(draft))}>Valider</button>
        </div>
      </div>
    </Dialog>
  );
}

export default StatsSelectionDialog;
