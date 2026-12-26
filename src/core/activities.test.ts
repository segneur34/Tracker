import { describe, expect, it } from 'vitest';
import {
  BATEAU_ACTIVITY, BIKE_INTERVALS_ACTIVITY, DEFAULT_ACTIVITIES, FAMILY_SHADES, GRAVEL_ACTIVITY, MARCHE_ACTIVITY, RUN_INTERVALS_ACTIVITY, SURF_ACTIVITY, SURF_FOIL_ACTIVITY, TESTS_ACTIVITY,
  MUSCU_ACTIVITY,
  VTT_ACTIVITY, activitiesOfFamily, activityBases,
  activityCounts, activityFamily, activityRemovalQuestion, activityTreatment, baseActivity, findActivity, insertActivity, intervalActivityFor, isActivityShown, isFamilyHidden,
  kindActivityLabel, trainingKindsOf,
  newActivityId, nextActivityColor, readActivities, recolorActivities, sessionActivity, upgradeActivities,
  visibleActivities, visibleFamilies, withHidden, type Activity,
} from './activities';
import {
  SPORT_FAMILIES, SPORT_PROFILES, countsInTotals, hasPositions, isLandTreatment, isSilentSport, isTestSport, sportFamily, sportTreatment, trainingKind,
  usesMarkCourse,
} from './sportProfiles';

const moth: Activity = { id: 'a-moth', name: 'Moth à foil', base: 'wingfoil', color: '#2e7d32' };
const trail: Activity = { id: 'a-trail', name: 'Trail', base: 'running', color: '#ef6c00' };
const voile = DEFAULT_ACTIVITIES[0];
/** Activités de départ sans la Marche ni le Bateau : la liste de la version 5. */
const [sail5, run5, route5, gravel5, vtt5] = DEFAULT_ACTIVITIES.filter((a) => a.id !== MARCHE_ACTIVITY.id && a.id !== BATEAU_ACTIVITY.id);
const [pied5, velo5] = [RUN_INTERVALS_ACTIVITY, BIKE_INTERVALS_ACTIVITY];
const surfs = [SURF_ACTIVITY.name, SURF_FOIL_ACTIVITY.name];

describe('readActivities', () => {
  it('rend celles du premier lancement quand la liste est absente', () => {
    expect(readActivities(undefined)).toEqual(DEFAULT_ACTIVITIES);
    // Une copie : la modifier ne touche pas la constante.
    const copy = readActivities(undefined);
    expect(copy).not.toBe(DEFAULT_ACTIVITIES);
    copy[0].name = 'Autre';
    copy.pop();
    expect(DEFAULT_ACTIVITIES[0].name).toBe('Voile');
    expect(DEFAULT_ACTIVITIES).toHaveLength(13);
    expect(DEFAULT_ACTIVITIES.map((a) => a.name)).toEqual([
      'Voile', 'Bateau', 'Course', 'Marche', 'Route', 'Gravel', 'VTT', 'Surf', 'Surf foil', 'Fractionné à pied', 'Fractionné vélo', 'Tests', 'Muscu',
    ]);
    expect(DEFAULT_ACTIVITIES[1].base).toBe('bateau');
    expect(DEFAULT_ACTIVITIES[3].base).toBe('running');
    expect(DEFAULT_ACTIVITIES.slice(4, 7).every((a) => a.base === 'cycling')).toBe(true);
    expect(DEFAULT_ACTIVITIES.slice(7).map((a) => a.base)).toEqual(['surf', 'surf', 'run-intervals', 'bike-intervals', 'run-test', 'muscu']);
  });

  it('garde une liste vide, écarte les entrées abîmées et les doublons', () => {
    expect(readActivities([])).toEqual([]);
    const list = readActivities([
      moth,
      { ...moth, name: 'Doublon' },
      { id: 'x', name: '  ', base: 'kite' },
      { id: 'y', name: 'Inconnu', base: 'parapente' },
      { id: 'z', name: ' Kite ', base: 'kite', color: 'rouge' },
    ]);
    expect(list).toEqual([moth, { id: 'z', name: 'Kite', base: 'kite', color: baseActivity('kite').color }]);
  });
});

describe('upgradeActivities', () => {
  const [sail, run, route] = [sail5, run5, route5];
  const oldCycling: Activity = { ...route, name: 'Vélo' };
  const intervals = [...surfs, RUN_INTERVALS_ACTIVITY.name, BIKE_INTERVALS_ACTIVITY.name, TESTS_ACTIVITY.name, MUSCU_ACTIVITY.name];

  it('renomme « Vélo » en « Route », même identifiant, et ajoute Gravel et VTT après lui, puis le fractionné', () => {
    const upgraded = upgradeActivities([sail, run, oldCycling], 1);
    expect(upgraded).toEqual(DEFAULT_ACTIVITIES);
    expect(upgraded[4].id).toBe('cycling');
  });

  it('range Gravel et VTT après la dernière activité vélo, ou en fin de liste sans activité vélo', () => {
    const upgraded = upgradeActivities([sail, oldCycling, run, trail], 1);
    expect(upgraded.map((a) => a.name)).toEqual(['Voile', 'Bateau', 'Route', 'Gravel', 'VTT', 'Course', 'Trail', 'Marche', ...intervals]);
    expect(upgradeActivities([sail, run], 1).map((a) => a.name)).toEqual(['Voile', 'Bateau', 'Course', 'Marche', 'Gravel', 'VTT', ...intervals]);
  });

  it('garde un nom choisi, et n\'ajoute pas une activité vélo qui existe déjà sous ce nom ou cet identifiant', () => {
    const mine: Activity = { id: 'a-mon-gravel', name: 'gravel', base: 'cycling', color: '#00838f' };
    const upgraded = upgradeActivities([sail, { ...route, name: 'Mon vélo' }, mine, { ...VTT_ACTIVITY, name: 'Enduro' }], 1);
    expect(upgraded.map((a) => a.name)).toEqual(['Voile', 'Bateau', 'Marche', 'Mon vélo', 'gravel', 'Enduro', ...intervals]);
    // Un « Gravel » de course n'empêche pas celui du vélo.
    const runningGravel: Activity = { id: 'a-x', name: 'Gravel', base: 'running', color: '#00838f' };
    expect(upgradeActivities([runningGravel], 1).map((a) => a.id)).toEqual([
      BATEAU_ACTIVITY.id, 'a-x', MARCHE_ACTIVITY.id, GRAVEL_ACTIVITY.id, VTT_ACTIVITY.id, SURF_ACTIVITY.id, SURF_FOIL_ACTIVITY.id, RUN_INTERVALS_ACTIVITY.id, BIKE_INTERVALS_ACTIVITY.id, TESTS_ACTIVITY.id, MUSCU_ACTIVITY.id,
    ]);
  });

  it("une liste de la version 2 ne reçoit que le fractionné et le surf : Gravel supprimé ne revient pas, « Vélo » n'est plus renommé", () => {
    const mine: Activity = { ...route, name: 'Vélo' };
    const upgraded = upgradeActivities([sail, run, mine, VTT_ACTIVITY], 2);
    expect(upgraded.map((a) => a.name)).toEqual(['Voile', 'Bateau', 'Course', 'Marche', 'Vélo', 'VTT', ...intervals]);
  });

  it("n'ajoute pas une activité de fractionné qui existe déjà sous ce nom dans sa famille", () => {
    const mine: Activity = { id: 'a-seance', name: 'fractionné à pied', base: 'bike-intervals', color: '#00838f' };
    expect(upgradeActivities([sail, mine], 2).map((a) => a.id)).toEqual([
      'wingfoil', BATEAU_ACTIVITY.id, MARCHE_ACTIVITY.id, SURF_ACTIVITY.id, SURF_FOIL_ACTIVITY.id, 'a-seance', BIKE_INTERVALS_ACTIVITY.id, TESTS_ACTIVITY.id, MUSCU_ACTIVITY.id,
    ]);
  });

  it('une liste de la version 4 reçoit le surf, avant le fractionné, dans ses nuances, et la Marche', () => {
    const upgraded = upgradeActivities([sail, run, RUN_INTERVALS_ACTIVITY], 4);
    expect(upgraded.map((a) => a.name)).toEqual(['Voile', 'Bateau', 'Course', 'Marche', 'Surf', 'Surf foil', 'Fractionné à pied', 'Tests', 'Muscu']);
    expect(upgraded.slice(4, 6).map((a) => a.color)).toEqual([FAMILY_SHADES.surf[0], FAMILY_SHADES.surf[1]]);
    // Un « Surf » déjà créé par l'utilisateur, sur ce calcul, n'est pas doublé.
    const mine: Activity = { id: 'a-surf', name: 'surf', base: 'surf', color: FAMILY_SHADES.surf[2] };
    expect(upgradeActivities([sail, mine], 4).map((a) => a.id)).toEqual(['wingfoil', BATEAU_ACTIVITY.id, MARCHE_ACTIVITY.id, 'a-surf', SURF_FOIL_ACTIVITY.id, TESTS_ACTIVITY.id, MUSCU_ACTIVITY.id]);
  });

  it('une liste de la version 5 reçoit la Marche, rangée après la dernière activité à pied, une seule fois, et Tests', () => {
    const upgraded = upgradeActivities([sail, run, trail, route, pied5], 5);
    expect(upgraded.map((a) => a.name)).toEqual(['Voile', 'Bateau', 'Course', 'Trail', 'Marche', 'Route', 'Fractionné à pied', 'Tests', 'Muscu']);
    expect(upgraded[4]).toEqual(MARCHE_ACTIVITY);
    expect(upgradeActivities(upgraded, 6)).toEqual(upgraded);
    // Supprimée ensuite, elle ne revient pas.
    expect(upgradeActivities([sail, run], 10).map((a) => a.name)).toEqual(['Voile', 'Course']);
  });

  it('une liste de la version 7 ne reçoit que Tests, après la dernière activité de l’Entraînement, dans sa nuance', () => {
    const upgraded = upgradeActivities([sail, run, pied5, velo5, route], 7);
    expect(upgraded.map((a) => a.id)).toEqual(['wingfoil', BATEAU_ACTIVITY.id, 'running', 'run-intervals', 'bike-intervals', TESTS_ACTIVITY.id, MUSCU_ACTIVITY.id, 'cycling']);
    expect(upgraded[5]).toEqual(TESTS_ACTIVITY);
    expect(upgradeActivities([sail, run], 10)).toEqual([sail, run]);
  });

  it('une liste de la version 8 ne reçoit que Muscu, une fois, après la dernière activité de l’Entraînement, dans sa nuance', () => {
    const upgraded = upgradeActivities([sail, run, pied5, TESTS_ACTIVITY, route], 8);
    expect(upgraded.map((a) => a.id)).toEqual(['wingfoil', BATEAU_ACTIVITY.id, 'running', 'run-intervals', TESTS_ACTIVITY.id, MUSCU_ACTIVITY.id, 'cycling']);
    expect(upgraded[5]).toEqual(MUSCU_ACTIVITY);
    expect(MUSCU_ACTIVITY.color).toBe(FAMILY_SHADES.fractionne[3]);
    expect(upgradeActivities(upgraded, 9)).toEqual(upgraded);
    // Supprimée ensuite, elle ne revient pas.
    expect(upgradeActivities([sail, run, pied5], 10).map((a) => a.id)).toEqual(['wingfoil', 'running', 'run-intervals']);
    // Une « Muscu » déjà créée dans l'Entraînement n'est pas doublée.
    const mine: Activity = { id: 'a-muscu', name: 'muscu', base: 'muscu', color: FAMILY_SHADES.fractionne[4] };
    expect(upgradeActivities([sail, mine], 8).map((a) => a.id)).toEqual(['wingfoil', BATEAU_ACTIVITY.id, 'a-muscu']);
  });

  it("n'ajoute pas la Marche si une activité à pied porte déjà ce nom, casse, accents et espaces ignorés", () => {
    for (const name of ['Marche', 'marche', ' MARCHÉ ', 'Marché']) {
      const mine: Activity = { id: 'a-ma-marche', name, base: 'running', color: FAMILY_SHADES.course[3] };
      expect(upgradeActivities([run, mine], 5).map((a) => a.id)).toEqual([BATEAU_ACTIVITY.id, 'running', 'a-ma-marche', TESTS_ACTIVITY.id, MUSCU_ACTIVITY.id]);
    }
    // Une « Marche » d'une autre famille ne l'empêche pas.
    const other: Activity = { id: 'a-marche-velo', name: 'Marche', base: 'cycling', color: FAMILY_SHADES.velo[3] };
    expect(upgradeActivities([run, other], 5).map((a) => a.id)).toEqual([BATEAU_ACTIVITY.id, 'running', MARCHE_ACTIVITY.id, 'a-marche-velo', TESTS_ACTIVITY.id, MUSCU_ACTIVITY.id]);
    // Sa couleur prise, elle reçoit la première nuance libre.
    const red: Activity = { ...trail, color: MARCHE_ACTIVITY.color };
    expect(upgradeActivities([run, red], 5).find((a) => a.id === MARCHE_ACTIVITY.id)!.color).toBe(FAMILY_SHADES.course[2]);
  });

  it('une liste de la version 9 reçoit le Bateau après la dernière activité de la voile, une fois (lot 205)', () => {
    const upgraded = upgradeActivities([sail, moth, run], 9);
    expect(upgraded.map((a) => a.id)).toEqual(['wingfoil', 'a-moth', BATEAU_ACTIVITY.id, 'running']);
    expect(upgraded[2]).toEqual(BATEAU_ACTIVITY);
    // Rejouée, rien de plus ; supprimé ensuite, il ne revient pas.
    expect(upgradeActivities(upgraded, 10)).toEqual(upgraded);
    expect(upgradeActivities([sail, run], 10)).toEqual([sail, run]);
    // Une activité qui calcule déjà en bateau suffit, quel que soit son nom.
    const regate: Activity = { id: 'a-regate', name: 'Régate', base: 'bateau', color: FAMILY_SHADES.voile[2] };
    expect(upgradeActivities([sail, regate, run], 9)).toEqual([sail, regate, run]);
    // L'ancienne « Voile » renommée « Bateau » calcule en wingfoil : le vrai Bateau s'ajoute à côté (version 10),
    // puis elle devient « Wing » (version 11), sans autre changement.
    const renamed: Activity = { ...sail, name: 'Bateau' };
    const both = upgradeActivities([renamed, run], 9);
    expect(both.map((a) => [a.id, a.name, a.base])).toEqual([
      ['wingfoil', 'Wing', 'wingfoil'], [BATEAU_ACTIVITY.id, 'Bateau', 'bateau'], ['running', 'Course', 'running'],
    ]);
    expect(both[0]).toEqual({ ...renamed, name: 'Wing' });
  });

  describe('version 11 : deux « Bateau » (lot 280)', () => {
    const wingBateau: Activity = { ...sail, name: 'Bateau' };

    it("l'ancienne « Voile » renommée « Bateau » devient « Wing » quand le vrai Bateau est là, le reste intact", () => {
      const list = [wingBateau, BATEAU_ACTIVITY, run];
      const upgraded = upgradeActivities(list, 10);
      expect(upgraded).toEqual([{ ...wingBateau, name: 'Wing' }, BATEAU_ACTIVITY, run]);
      expect(upgraded[0]).toMatchObject({ id: sail.id, color: sail.color, base: 'wingfoil' });
      // La liste reçue n'est pas modifiée.
      expect(wingBateau.name).toBe('Bateau');
    });

    it('sans vrai Bateau dans la liste, rien ne change', () => {
      const list = [wingBateau, run];
      expect(upgradeActivities(list, 10)).toEqual(list);
    });

    it('« bateau » en minuscules ou entouré d’espaces compte aussi ; le calcul autre que wingfoil donne son libellé', () => {
      const kiteBateau: Activity = { id: 'a-k', name: ' bateau ', base: 'kite', color: FAMILY_SHADES.voile[3] };
      const upgraded = upgradeActivities([{ ...wingBateau, name: 'bateau' }, kiteBateau, BATEAU_ACTIVITY], 10);
      expect(upgraded.map((a) => a.name)).toEqual(['Wing', SPORT_PROFILES.kite.label, 'Bateau']);
    });

    it('un second passage est sans effet, et une activité renommée « Bateau » ensuite n’est plus touchée', () => {
      const once = upgradeActivities([wingBateau, BATEAU_ACTIVITY, run], 10);
      expect(upgradeActivities(once, 11)).toEqual(once);
      const again = once.map((a) => (a.id === sail.id ? { ...a, name: 'Bateau' } : a));
      expect(upgradeActivities(again, 11)).toEqual(again);
    });

    it('une liste déjà neuve (un seul Bateau, ou aucun nom en double) reste inchangée', () => {
      const fresh = [sail, BATEAU_ACTIVITY, run];
      expect(upgradeActivities(fresh, 10)).toEqual(fresh);
      expect(upgradeActivities(fresh, 11)).toEqual(fresh);
    });
  });

  it('prend une couleur libre si la sienne est déjà portée', () => {
    const olive: Activity = { ...moth, color: GRAVEL_ACTIVITY.color };
    const gravel = upgradeActivities([olive], 1).find((a) => a.id === GRAVEL_ACTIVITY.id)!;
    expect(gravel.color).not.toBe(GRAVEL_ACTIVITY.color);
  });

  it('ne change plus rien une fois faite', () => {
    const once = upgradeActivities([sail, oldCycling, run, trail], 1);
    expect(upgradeActivities(once, 6)).toEqual(once);
  });
});

describe('famille et traitement', () => {
  it('range le fractionné dans sa famille, traité comme la course ou le vélo', () => {
    expect(activityFamily(RUN_INTERVALS_ACTIVITY)).toBe('fractionne');
    expect(activityFamily(BIKE_INTERVALS_ACTIVITY)).toBe('fractionne');
    expect(activityTreatment(RUN_INTERVALS_ACTIVITY)).toBe('course');
    expect(activityTreatment(BIKE_INTERVALS_ACTIVITY)).toBe('velo');
  });

  it('range le surf dans sa famille, traité à part', () => {
    expect(activityFamily(SURF_FOIL_ACTIVITY)).toBe('surf');
    expect(activityTreatment(SURF_FOIL_ACTIVITY)).toBe('surf');
  });

  it('confond famille et traitement pour les autres calculs', () => {
    for (const a of DEFAULT_ACTIVITIES.slice(0, 6)) expect(activityTreatment(a)).toBe(activityFamily(a));
    expect(activityTreatment(moth)).toBe('voile');
  });
});

describe('insertActivity', () => {
  const [sail, run, route, gravel, vtt] = [sail5, run5, route5, gravel5, vtt5];
  const names = (list: Activity[]) => list.map((a) => a.name);
  const intervals = [RUN_INTERVALS_ACTIVITY.name, BIKE_INTERVALS_ACTIVITY.name, TESTS_ACTIVITY.name, MUSCU_ACTIVITY.name];

  it('range une activité après la dernière de sa famille', () => {
    expect(names(insertActivity(DEFAULT_ACTIVITIES, moth))).toEqual(['Voile', 'Bateau', 'Moth à foil', 'Course', 'Marche', 'Route', 'Gravel', 'VTT', ...surfs, ...intervals]);
    expect(names(insertActivity(DEFAULT_ACTIVITIES, trail))).toEqual(['Voile', 'Bateau', 'Course', 'Marche', 'Trail', 'Route', 'Gravel', 'VTT', ...surfs, ...intervals]);
    const tandem: Activity = { id: 'a-tandem', name: 'Tandem', base: 'cycling', color: '#ad1457' };
    expect(names(insertActivity(DEFAULT_ACTIVITIES, tandem))).toEqual(['Voile', 'Bateau', 'Course', 'Marche', 'Route', 'Gravel', 'VTT', 'Tandem', ...surfs, ...intervals]);
    const pyramide: Activity = { id: 'a-pyramide', name: 'Pyramide', base: 'run-intervals', color: '#00838f' };
    expect(names(insertActivity(DEFAULT_ACTIVITIES, pyramide))).toEqual(['Voile', 'Bateau', 'Course', 'Marche', 'Route', 'Gravel', 'VTT', ...surfs, ...intervals, 'Pyramide']);
  });

  it('sans activité de sa famille, la place avant les familles qui la suivent', () => {
    expect(names(insertActivity([route, gravel, vtt], trail))).toEqual(['Trail', 'Route', 'Gravel', 'VTT']);
    expect(names(insertActivity([run, route], sail))).toEqual(['Voile', 'Course', 'Route']);
    expect(names(insertActivity([sail], vtt))).toEqual(['Voile', 'VTT']);
    expect(names(insertActivity([], moth))).toEqual(['Moth à foil']);
  });
});

describe('sessionActivity', () => {
  const activities = [voile, moth, trail];

  it("prend l'activité désignée par la fiche", () => {
    expect(sessionActivity(activities, 'a-moth', 'wingfoil')).toBe(moth);
  });

  it("une activité supprimée rattache la session à l'activité de départ de son calcul, si elle existe (04/12)", () => {
    expect(sessionActivity(activities, 'a-supprimee', 'wingfoil')).toBe(voile);
    expect(sessionActivity([trail, ...DEFAULT_ACTIVITIES], 'a-supprimee', 'running')?.id).toBe('running');
  });

  it("sans activité de départ, la première de la liste au même calcul ; sans aucune, le nom du calcul (L7-5)", () => {
    expect(sessionActivity([moth, trail], 'a-supprimee', 'wingfoil')).toBe(moth);
    expect(sessionActivity([moth, trail], 'a-supprimee', 'running')).toBe(trail);
    expect(sessionActivity(activities, 'a-supprimee', 'kite')).toEqual(baseActivity('kite'));
  });

  it("l'activité de départ supprimée puis recréée sous le même identifiant reprend les sessions, nom et couleur compris", () => {
    // Voile de départ supprimée : ses sessions et celles d'une activité disparue vont à une autre du même calcul.
    expect(sessionActivity([moth, trail], 'wingfoil', 'wingfoil')).toBe(moth);
    // Recréée (identifiant du calcul), renommée et recolorée : elle reprend les deux.
    const wing: Activity = { id: 'wingfoil', name: 'Wing', base: 'wingfoil', color: '#6236c9' };
    expect(sessionActivity([moth, wing], 'wingfoil', 'wingfoil')).toBe(wing);
    expect(sessionActivity([moth, wing], 'a-supprimee', 'wingfoil')).toBe(wing);
    // Une « Voile » créée à neuf porte un autre identifiant : elle ne reprend les sessions que sans celle de départ.
    const neuve: Activity = { id: 'a-voile', name: 'Voile', base: 'wingfoil', color: '#6236c9' };
    expect(sessionActivity([neuve, trail], 'a-supprimee', 'wingfoil')).toBe(neuve);
    expect(sessionActivity([neuve, wing], 'a-supprimee', 'wingfoil')).toBe(wing);
  });

  it("bateau : l'activité de départ est « Bateau » (a-bateau), pas l'identifiant du calcul", () => {
    const catamaran: Activity = { id: 'a-catamaran', name: 'Catamaran', base: 'bateau', color: '#123456' };
    expect(sessionActivity([voile, BATEAU_ACTIVITY], 'a-catamaran', 'bateau')).toBe(BATEAU_ACTIVITY);
    expect(sessionActivity([voile, BATEAU_ACTIVITY, catamaran], 'a-catamaran', 'bateau')).toBe(catamaran);
    expect(sessionActivity([voile], 'a-catamaran', 'bateau')).toEqual(baseActivity('bateau'));
    // Une activité de départ d'un autre calcul ne reprend pas la session.
    expect(sessionActivity([{ ...BATEAU_ACTIVITY, base: 'wingfoil' }], 'a-catamaran', 'bateau')).toEqual(baseActivity('bateau'));
  });

  it("une fiche sans activité va à l'activité de même identifiant que son calcul, sinon à la première de ce calcul", () => {
    expect(sessionActivity(activities, null, 'wingfoil')).toBe(voile);
    expect(sessionActivity([moth, trail], undefined, 'running')).toBe(trail);
    expect(sessionActivity(activities, null, 'kite')).toEqual(baseActivity('kite'));
  });

  it('rend null pour une session à classer', () => {
    expect(sessionActivity(activities, 'a-moth', null)).toBeNull();
  });

  it("n'accepte pas une activité d'un autre calcul", () => {
    expect(sessionActivity(activities, 'a-trail', 'wingfoil')).toBe(voile);
    expect(sessionActivity([moth, trail], 'a-trail', 'wingfoil')).toBe(moth);
    expect(sessionActivity([trail], 'a-trail', 'wingfoil')).toEqual(baseActivity('wingfoil'));
  });
});

describe('question avant de supprimer une activité (L7-5)', () => {
  const route: Activity = { id: 'a-route', name: 'Route', base: 'cycling', color: '#2c7231' };
  const vtt: Activity = { ...VTT_ACTIVITY, name: 'Tout-terrain' };

  it('nomme l’activité où les sessions seront rangées, et compte les itinéraires', () => {
    // « Route » recréée sous un autre identifiant que celle de départ.
    const list = [route, GRAVEL_ACTIVITY, vtt];
    const ask = (ids: (string | null)[]) => activityRemovalQuestion(list, GRAVEL_ACTIVITY, ids);
    const base = 'Supprimer l\'activité « Gravel » ? Ses sessions restent, rangées sous « Route », et ses réglages sont effacés.';
    expect(ask([null, 'a-route'])).toBe(base);
    expect(ask(['a-route', GRAVEL_ACTIVITY.id])).toBe(`${base} 1 itinéraire n'aura plus d'activité.`);
    expect(ask([GRAVEL_ACTIVITY.id, null, GRAVEL_ACTIVITY.id])).toBe(`${base} 2 itinéraires n'auront plus d'activité.`);
    expect(sessionActivity([route, vtt], GRAVEL_ACTIVITY.id, 'cycling')).toBe(route);
  });

  it('activité de départ supprimée : une autre du même calcul, sinon le nom du calcul, que ses itinéraires gardent', () => {
    expect(activityRemovalQuestion([voile, moth], voile, [])).toContain('rangées sous « Moth à foil »');
    const alone = activityRemovalQuestion([voile, trail], voile, [voile.id]);
    expect(alone).toContain(`rangées sous « ${SPORT_PROFILES.wingfoil.label} »`);
    expect(alone).not.toContain('itinéraire');
  });
});

describe('findActivity et activitiesOfFamily', () => {
  it("retrouve une activité, ou l'activité de base d'un calcul", () => {
    expect(findActivity([moth], 'a-moth')).toBe(moth);
    expect(findActivity([moth], 'bateau')).toEqual(baseActivity('bateau'));
    expect(findActivity([moth], 'a-inconnue')).toBeNull();
    expect(findActivity([moth], null)).toBeNull();
  });

  it('range par famille', () => {
    expect(activitiesOfFamily([voile, moth, trail], 'voile')).toEqual([voile, moth]);
    expect(activitiesOfFamily([voile, moth, trail], 'course')).toEqual([trail]);
  });

  it('range le vélo dans sa propre famille, ni en course ni en voile', () => {
    const gravel: Activity = { id: 'a-gravel', name: 'Gravel', base: 'cycling', color: '#00695c' };
    expect(activitiesOfFamily([voile, trail, gravel], 'velo')).toEqual([gravel]);
    expect(activitiesOfFamily([voile, trail, gravel], 'course')).toEqual([trail]);
    expect(sessionActivity([voile, trail, gravel], null, 'cycling')).toBe(gravel);
  });
});

describe('newActivityId et nextActivityColor', () => {
  it('tire un identifiant unique du nom, jamais celui d\'un calcul', () => {
    expect(newActivityId('Moth à foil', [])).toBe('a-moth-a-foil');
    expect(newActivityId('Moth à foil', [{ ...moth, id: 'a-moth-a-foil' }])).toBe('a-moth-a-foil-2');
    expect(newActivityId('Kite', [])).toBe('a-kite');
    expect(newActivityId('10 000 m', [])).toBe('a-10-000-m');
    expect(newActivityId('!!!', [])).toBe('a-activite');
  });

  it('propose la première nuance libre de la famille, puis les reprend dans l\'ordre', () => {
    expect(nextActivityColor([voile], 'voile')).toBe(FAMILY_SHADES.voile[1]);
    expect(nextActivityColor([voile], 'course')).toBe(FAMILY_SHADES.course[0]);
    const six = FAMILY_SHADES.velo.map((color, i): Activity => ({ id: `v${i}`, name: `V${i}`, base: 'cycling', color }));
    expect(nextActivityColor(six, 'velo')).toBe(FAMILY_SHADES.velo[0]);
    expect(nextActivityColor([...six, { ...six[0], id: 'v6' }], 'velo')).toBe(FAMILY_SHADES.velo[1]);
  });
});

describe('recolorActivities (version 4)', () => {
  const [sail, run, route, gravel, vtt, pied, velo] = [sail5, run5, route5, gravel5, vtt5, pied5, velo5];
  const old = (a: Activity, color: string): Activity => ({ ...a, color });

  it('donne à une liste d\'avant les nuances de chaque famille, dans l\'ordre de la liste', () => {
    const before = [old(sail, '#1565c0'), old(moth, '#2e7d32'), old(run, '#bf360c'), old(route, '#00695c'), old(gravel, '#9e9d24'),
      old(vtt, '#5d4037'), old(pied, '#ad1457'), old(velo, '#ef6c00')];
    expect(recolorActivities(before).map((a) => a.color)).toEqual([
      FAMILY_SHADES.voile[0], FAMILY_SHADES.voile[1], FAMILY_SHADES.course[0], FAMILY_SHADES.velo[0], FAMILY_SHADES.velo[1],
      FAMILY_SHADES.velo[2], FAMILY_SHADES.fractionne[0], FAMILY_SHADES.fractionne[1],
    ]);
  });

  it('garde une nuance déjà juste, et recolore un doublon ou la nuance d\'une autre famille', () => {
    const kept = old(moth, FAMILY_SHADES.voile[0]);
    const twin = old(sail, FAMILY_SHADES.voile[0]);
    const foreign = old(trail, FAMILY_SHADES.voile[2]);
    expect(recolorActivities([twin, kept, foreign]).map((a) => a.color)).toEqual([
      FAMILY_SHADES.voile[0], FAMILY_SHADES.voile[1], FAMILY_SHADES.course[0],
    ]);
    // Une nuance juste plus bas dans la liste reste à son activité.
    const later = old(moth, FAMILY_SHADES.voile[0]);
    expect(recolorActivities([old(sail, '#123456'), later]).map((a) => a.color)).toEqual([FAMILY_SHADES.voile[1], FAMILY_SHADES.voile[0]]);
  });

  it('ne change rien à une liste déjà juste', () => {
    expect(recolorActivities(DEFAULT_ACTIVITIES)).toEqual(DEFAULT_ACTIVITIES);
  });

  it('passe par upgradeActivities pour une liste de la version 3', () => {
    expect(upgradeActivities([old(sail, '#1565c0'), old(run, '#bf360c')], 3).map((a) => a.color)).toEqual([
      FAMILY_SHADES.voile[0], FAMILY_SHADES.voile[1], FAMILY_SHADES.course[0], FAMILY_SHADES.course[1], FAMILY_SHADES.surf[0], FAMILY_SHADES.surf[1], FAMILY_SHADES.fractionne[2], FAMILY_SHADES.fractionne[3],
    ]);

  });
});

describe('activityCounts', () => {
  it('compte dans l’ordre donné, puis dans l’ordre d’apparition, sans les activités absentes', () => {
    const kite = baseActivity('kite');
    const counts = activityCounts([moth, null, kite, moth, voile], [voile, trail, moth]);
    expect(counts.map((c) => [c.activity.id, c.count])).toEqual([[voile.id, 1], [moth.id, 2], ['kite', 1]]);
  });
});

describe('familles et activités cachées (point 100)', () => {
  const hiddenVtt = withHidden(VTT_ACTIVITY, true);
  const withVtt = DEFAULT_ACTIVITIES.map((a) => (a.id === VTT_ACTIVITY.id ? hiddenVtt : a));

  it('readActivities garde « hidden: true » et ignore toute autre valeur', () => {
    const [kept, ignored] = readActivities([{ ...moth, hidden: true }, { ...trail, hidden: 'oui' }]);
    expect(kept).toEqual({ ...moth, hidden: true });
    expect(ignored).toEqual(trail);
    expect('hidden' in ignored).toBe(false);
  });

  it('withHidden pose ou retire le champ, sans le laisser à faux', () => {
    expect(withHidden(moth, true)).toEqual({ ...moth, hidden: true });
    expect(withHidden(withHidden(moth, true), false)).toEqual(moth);
    expect('hidden' in withHidden(withHidden(moth, true), false)).toBe(false);
  });

  it("une liste mise à jour garde l'activité cachée", () => {
    const old = [voile, withHidden(trail, true)];
    expect(upgradeActivities(old, 4).find((a) => a.id === trail.id)?.hidden).toBe(true);
  });

  it('une famille est cachée par Réglages, ou quand toutes ses activités le sont', () => {
    expect(isFamilyHidden(DEFAULT_ACTIVITIES, ['surf'], 'surf')).toBe(true);
    expect(isFamilyHidden(withVtt, [], 'velo')).toBe(false);
    const allBikes = DEFAULT_ACTIVITIES.map((a) => (activityFamily(a) === 'velo' ? withHidden(a, true) : a));
    expect(isFamilyHidden(allBikes, [], 'velo')).toBe(true);
    // Sans activité, une famille est cachée aussi.
    expect(isFamilyHidden([voile], [], 'surf')).toBe(true);
    expect(isFamilyHidden([voile], [], 'voile')).toBe(false);
  });

  it('visibleFamilies et visibleActivities', () => {
    expect(visibleFamilies(withVtt, ['surf'])).toEqual(['voile', 'course', 'velo', 'fractionne']);
    expect(visibleActivities(withVtt, [], 'velo').map((a) => a.name)).toEqual(['Route', 'Gravel']);
    expect(visibleActivities(withVtt, ['surf']).map((a) => a.name)).not.toContain('Surf foil');
    expect(visibleActivities(withVtt, ['surf']).map((a) => a.name)).not.toContain('VTT');
  });

  it("l'activité de base d'un calcul suit sa famille", () => {
    expect(isActivityShown(baseActivity('kite'), DEFAULT_ACTIVITIES, [])).toBe(true);
    expect(isActivityShown(baseActivity('kite'), DEFAULT_ACTIVITIES, ['voile'])).toBe(false);
    expect(isActivityShown(hiddenVtt, withVtt, [])).toBe(false);
  });

});

describe('usesMarkCourse', () => {
  it('voile et surf naviguent sur un parcours de balises, pas la course, le vélo ni le fractionné', () => {
    expect(SPORT_FAMILIES.filter(usesMarkCourse)).toEqual(['voile', 'surf']);
    expect(usesMarkCourse(activityFamily(SURF_FOIL_ACTIVITY))).toBe(true);
    expect(usesMarkCourse(activityFamily(trail))).toBe(false);
  });
});

describe('types d’entraînement (24/10)', () => {
  it('rangent le fractionné à pied et à vélo sous « Fractionné »', () => {
    expect(trainingKindsOf([RUN_INTERVALS_ACTIVITY, BIKE_INTERVALS_ACTIVITY])).toEqual(['fractionne']);
    expect(trainingKindsOf([trail, voile])).toEqual([]);
    expect(trainingKindsOf([TESTS_ACTIVITY, RUN_INTERVALS_ACTIVITY])).toEqual(['fractionne', 'tests']);
    expect(kindActivityLabel(TESTS_ACTIVITY, 'tests')).toBe('Tests');
  });

  it('rangent la muscu sous « Muscu », dans l’Entraînement, sans position (lot I du 25/10)', () => {
    expect(trainingKindsOf(DEFAULT_ACTIVITIES)).toEqual(['fractionne', 'tests', 'muscu']);
    expect(kindActivityLabel(MUSCU_ACTIVITY, 'muscu')).toBe('Muscu');
    expect(trainingKind('muscu')).toBe('muscu');
    expect(sportFamily('muscu')).toBe('fractionne');
    expect(sportTreatment('muscu')).toBe('muscu');
    expect(isLandTreatment(sportTreatment('muscu'))).toBe(false);
    expect((Object.keys(SPORT_PROFILES) as (keyof typeof SPORT_PROFILES)[]).filter((s) => !hasPositions(s))).toEqual(['muscu', 'night-hr']);
    const muscu = SPORT_PROFILES.muscu;
    expect(muscu.recording.autoPauseSpeedMs).toBe(0);
    expect([muscu.jumps, muscu.intervals, muscu.cadence, muscu.loopReturnMaxRatio, muscu.terrainElevationStepM]).toEqual([null, null, null, null, null]);
    expect(muscu.topTargets).toEqual([]);
    expect(muscu.heartRate.thresholdOffsetBpm).toBe(0);
    expect(isSilentSport('muscu')).toBe(false);
    expect(countsInTotals('muscu')).toBe(true);
  });

  it('rangent la FC de nuit sous « Tests », sans position, silencieuse et hors des cumuls (lot 213)', () => {
    expect(trainingKind('night-hr')).toBe('tests');
    expect(isTestSport('night-hr')).toBe(true);
    expect(sportFamily('night-hr')).toBe('fractionne');
    expect(sportTreatment('night-hr')).toBe('muscu');
    expect(hasPositions('night-hr')).toBe(false);
    const night = SPORT_PROFILES['night-hr'];
    expect(night.label).toBe('FC de nuit');
    expect(night.recording.autoPauseSpeedMs).toBe(0);
    expect([night.jumps, night.intervals, night.cadence, night.loopReturnMaxRatio, night.terrainElevationStepM]).toEqual([null, null, null, null, null]);
    // Seul calcul silencieux et seul hors des cumuls.
    const sports = Object.keys(SPORT_PROFILES) as (keyof typeof SPORT_PROFILES)[];
    expect(sports.filter(isSilentSport)).toEqual(['night-hr']);
    expect(sports.filter((s) => !countsInTotals(s))).toEqual(['night-hr']);
    // Pas une activité de départ, ni un calcul proposé à la création d'une activité ; sa session prend l'activité du calcul.
    expect(DEFAULT_ACTIVITIES.some((a) => a.base === 'night-hr')).toBe(false);
    expect(activityBases('fractionne')).toEqual(['run-intervals', 'bike-intervals', 'run-test', 'muscu']);
    expect(baseActivity('night-hr')).toMatchObject({ id: 'night-hr', name: 'FC de nuit', base: 'night-hr' });
  });

  it('proposent à la création d’une activité tous les calculs de la famille hors de la FC de nuit', () => {
    for (const family of SPORT_FAMILIES) {
      const bases = activityBases(family);
      expect(bases.length).toBeGreaterThan(0);
      expect(bases.every((b) => sportFamily(b) === family && b !== 'night-hr')).toBe(true);
    }
  });

  it('nomment une activité sous son type sans le nom du type', () => {
    expect(kindActivityLabel(RUN_INTERVALS_ACTIVITY, 'fractionne')).toBe('à pied');
    expect(kindActivityLabel(BIKE_INTERVALS_ACTIVITY, 'fractionne')).toBe('vélo');
    expect(kindActivityLabel({ ...RUN_INTERVALS_ACTIVITY, name: 'Piste du stade' }, 'fractionne')).toBe('Piste du stade');
    expect(kindActivityLabel({ ...RUN_INTERVALS_ACTIVITY, name: 'Fractionné' }, 'fractionne')).toBe('Fractionné');
  });
});

describe('intervalActivityFor (19/10)', () => {
  const fractionne = [RUN_INTERVALS_ACTIVITY, BIKE_INTERVALS_ACTIVITY];

  it('à pied : Fractionné à pied ; à vélo : Fractionné vélo', () => {
    expect(intervalActivityFor(trail, fractionne)).toBe(RUN_INTERVALS_ACTIVITY);
    expect(intervalActivityFor(GRAVEL_ACTIVITY, fractionne)).toBe(BIKE_INTERVALS_ACTIVITY);
  });

  it('rien à demander en Fractionné, en voile, en surf, ni sans activité qui convienne', () => {
    expect(intervalActivityFor(RUN_INTERVALS_ACTIVITY, fractionne)).toBeNull();
    expect(intervalActivityFor(voile, fractionne)).toBeNull();
    expect(intervalActivityFor(SURF_ACTIVITY, fractionne)).toBeNull();
    expect(intervalActivityFor(trail, [BIKE_INTERVALS_ACTIVITY])).toBeNull();
    expect(intervalActivityFor(trail, [])).toBeNull();
  });
});
