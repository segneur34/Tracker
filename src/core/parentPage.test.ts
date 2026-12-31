import { describe, expect, it } from 'vitest';
import {
  COMPARE_PATH, FROM_MAP, FROM_RECENT, HOME_PATH, LEGACY_PROFILE_PATH, MAP_PATH, MAP_RESUME_PATH, PROFILE_PATH, RECENT_PATH, SELECTION_PATH, SETTINGS_SENSORS_PATH,
  STATISTICS_PATH, TRACELESS_PATH, analysisAddress, analysisBackPath, analysisOrigin, analysisPath, compareAddressOf, comparePagePath, isFromMap, isFromRecent, isFromSelection, isMapResume, isProfileSubpage, isTraceless, mapSelectionPath, recentSpotPath, selectionOriginOf, selectionSearchOf, spotFilterOf,
  legacyRedirect, libraryPath, parentPage, planningViewOf, planningViewPath, sessionFamily, settingsBlockFromSearch, settingsTrashPath, sortedListOf,
} from './parentPage';

describe('Planifier ouvert sur une vue (élément 397)', () => {
  const reread = (view: { lat: number; lon: number; zoom: number }) => {
    const path = planningViewPath(view);
    return planningViewOf(path.slice(path.indexOf('?')));
  };

  it('écrit le centre à cinq décimales et le zoom, puis les relit', () => {
    expect(planningViewPath({ lat: 43.5212345678, lon: -3.9, zoom: 14 })).toBe('/itineraires?vue=43.52123,-3.9,14');
    expect(reread({ lat: 43.5212345678, lon: -3.9, zoom: 14 })).toEqual({ lat: 43.52123, lon: -3.9, zoom: 14 });
    expect(reread({ lat: 0.0000001, lon: -0.0000001, zoom: 0 })).toMatchObject({ lat: 0, zoom: 0 });
    expect(planningViewOf('?vue=43.5%2C3.9%2C14')).toEqual({ lat: 43.5, lon: 3.9, zoom: 14 });
  });

  it('ramène dans ses bornes une carte glissée autour du monde ou au-delà du pôle', () => {
    expect(reread({ lat: 43.5, lon: 363.9, zoom: 3 })).toEqual({ lat: 43.5, lon: 3.9, zoom: 3 });
    expect(reread({ lat: 43.5, lon: -190, zoom: 3 })).toEqual({ lat: 43.5, lon: 170, zoom: 3 });
    expect(reread({ lat: 89, lon: 3.9, zoom: 1 })).toEqual({ lat: 85, lon: 3.9, zoom: 1 });
  });

  it('refuse une vue absente, incomplète ou absurde', () => {
    for (const search of [
      '', '?itineraire=x', '?vue=', '?vue=,,', '?vue=43.5,3.9', '?vue=43.5,3.9,14,1', '?vue=43.5,,14', '?vue=a,3.9,14', '?vue=NaN,3.9,14',
      '?vue=43.5,Infinity,14', '?vue=91,3.9,14', '?vue=43.5,181,14', '?vue=43.5,3.9,-1', '?vue=43.5,3.9,40', '?vue=0x10,3.9,14', '?vue=1e1,3.9,14',
    ]) expect(planningViewOf(search), search).toBeNull();
  });

  it('le retour d’Android ramène à l’accueil, comme depuis Planifier', () => {
    expect(parentPage('/itineraires', '?vue=43.5,3.9,14')).toBe(HOME_PATH);
  });
});

describe('Réglages ouverts sur un bloc (lot 232)', () => {
  it("lit le bloc désigné par l'adresse de Réglages, rien sans paramètre", () => {
    expect(settingsBlockFromSearch(SETTINGS_SENSORS_PATH.slice(SETTINGS_SENSORS_PATH.indexOf('?')))).toBe('capteurs');
    expect(settingsBlockFromSearch('')).toBeNull();
    expect(settingsBlockFromSearch('?activite=x')).toBeNull();
  });

  it('Réglages ouverts par le lien de la ceinture renvoient à Enregistrer, sinon au Profil', () => {
    expect(SETTINGS_SENSORS_PATH).toBe('/parametres?bloc=capteurs');
    expect(parentPage('/parametres', '?bloc=capteurs')).toBe('/enregistrer');
    expect(parentPage('/parametres/', '?bloc=capteurs')).toBe('/enregistrer');
    expect(parentPage('/parametres', '?bloc=autre')).toBe(PROFILE_PATH);
    expect(parentPage('/parametres', '')).toBe(PROFILE_PATH);
  });
});

describe('Réglages ouverts sur la corbeille depuis une bibliothèque (lot 268)', () => {
  it("porte le bloc, la famille et le filtre d'activité", () => {
    expect(settingsTrashPath('course')).toBe('/parametres?bloc=corbeille&famille=course');
    expect(settingsTrashPath('velo', 'a-vtt é')).toBe('/parametres?bloc=corbeille&famille=velo&activite=a-vtt+%C3%A9');
    expect(settingsBlockFromSearch('?bloc=corbeille&famille=course')).toBe('corbeille');
  });

  it('le retour ramène à la bibliothèque, filtre compris ; sans famille connue, au Profil', () => {
    const search = (path: string) => path.slice(path.indexOf('?'));
    expect(parentPage('/parametres', search(settingsTrashPath('voile')))).toBe('/voile');
    expect(parentPage('/parametres', search(settingsTrashPath('velo', 'a-vtt é')))).toBe(libraryPath('velo', 'a-vtt é'));
    expect(parentPage('/parametres', '?bloc=corbeille')).toBe(PROFILE_PATH);
    expect(parentPage('/parametres', '?bloc=corbeille&famille=inconnue')).toBe(PROFILE_PATH);
  });
});

describe('parentPage', () => {
  it('rien au-dessus du Profil, la page de base, ancienne adresse comprise (lot 238)', () => {
    expect(PROFILE_PATH).toBe('/');
    expect(parentPage('/', '')).toBeNull();
    expect(parentPage('/', '?periode=annee')).toBeNull();
    expect(parentPage('/profil', '')).toBeNull();
    expect(parentPage('/profil/', '')).toBeNull();
  });

  describe('comparaison (éléments 388 et 393)', () => {
    const searchOf = (address: string) => address.slice(address.indexOf('?'));
    const up = (address: string) => parentPage(COMPARE_PATH, address.startsWith(`${COMPARE_PATH}?`) ? searchOf(address) : '');
    const START = { family: 'course', file: null, others: [], table: false, mixed: false, activity: null, from: null } as const;
    const TABLE = { ...START, file: 'une sortie & été.gpx', others: ['b.gpx', 'c.gpx'], table: true, activity: 'trail' } as const;

    it('depuis Statistiques : le tableau, la liste cochée, la liste de départ, puis Statistiques', () => {
      const table = comparePagePath(TABLE);
      expect(compareAddressOf(searchOf(table))).toEqual(TABLE);
      const list = up(table)!;
      expect(compareAddressOf(searchOf(list))).toEqual({ ...TABLE, table: false });
      const start = up(list)!;
      expect(compareAddressOf(searchOf(start))).toEqual({ ...START, activity: 'trail' });
      expect(up(start)).toBe(STATISTICS_PATH);
    });

    it('ouverte dans « Tout », la liste de départ garde les deux sports', () => {
      expect(comparePagePath({ family: null })).toBe(COMPARE_PATH);
      const list = comparePagePath({ ...START, file: 'a.gpx', mixed: true });
      expect(up(list)).toBe(COMPARE_PATH);
      expect(up(COMPARE_PATH)).toBe(STATISTICS_PATH);
    });

    it('depuis une zone de la carte : les autres, le départ, puis la liste ou la carte telle que quittée', () => {
      const zone = 'zone=rect%2C1%2C2%2C3%2C4&sans=voile&activite=trail';
      for (const from of [`${SELECTION_PATH}?${zone}`, mapSelectionPath(zone)]) {
        const table = comparePagePath({ ...TABLE, mixed: true, from });
        expect(compareAddressOf(searchOf(table)).from).toBe(from);
        const start = up(up(table)!)!;
        expect(compareAddressOf(searchOf(start))).toEqual({ ...START, family: null, activity: 'trail', from });
        expect(up(start)).toBe(from);
        expect(selectionSearchOf(from)).toContain('zone=rect');
      }
      expect(isMapResume(searchOf(mapSelectionPath(zone)))).toBe(true);
    });

    it('depuis des sorties semblables : droit au retour, sauf si la sortie de départ a changé', () => {
      const from = `${SELECTION_PATH}?semblables=a.gpx`;
      expect(up(comparePagePath({ ...START, file: 'a.gpx', mixed: true, from }))).toBe(from);
      const start = up(comparePagePath({ ...START, file: 'z.gpx', mixed: true, from }))!;
      expect(compareAddressOf(searchOf(start))).toMatchObject({ family: null, file: null, from });
      expect(up(start)).toBe(from);
    });

    it('une origine de la carte est réduite à une sélection ; toute autre est refusée', () => {
      const fromOf = (retour: string) => compareAddressOf(`?retour=${encodeURIComponent(retour)}`).from;
      expect(fromOf('/carte/sorties?semblables=a.gpx&autre=1')).toBe('/carte/sorties?semblables=a.gpx');
      expect(fromOf('/carte?zone=rect,1,2,3,4&autre=1')).toBe(mapSelectionPath('zone=rect%2C1%2C2%2C3%2C4'));
      for (const bad of ['/carte', '/carte?reprise=1', '/carte/sorties', '/carte/sorties?zone=', '/carte/sorties?sans=voile', '//ailleurs/carte/sorties?zone=1', 'https://ailleurs.fr/carte?zone=1', '/carte/autre?zone=1']) expect(fromOf(bad)).toBeNull();
      // La sélection d'où vient une analyse n'est pas celle d'une comparaison ouverte de cette analyse.
      expect(selectionSearchOf('/course/analyse?session=a.gpx&depuis=selection&zone=rect%2C1%2C2%2C3%2C4')).toBeNull();
      expect(selectionSearchOf(null)).toBeNull();
    });

    it('depuis une analyse : le retour y ramène, avec son origine', () => {
      const spot = { ...FROM_RECENT, lieu: 'Le Lac & co', periode: 'annee' };
      for (const from of [undefined, 'trail', FROM_RECENT, spot, { ...FROM_RECENT, sansTrace: true }, FROM_MAP, selectionOriginOf('zone=c_43.1_5.9_200&sans=velo&periode=30')]) {
        const analysis = analysisPath('fractionne', 'une sortie & été.gpx', from);
        const origin = analysisOrigin('/fractionne/analyse', searchOf(analysis), 'fractionne', 'une sortie & été.gpx');
        const list = up(comparePagePath({ ...TABLE, from: origin }))!;
        const [path, search] = up(list)!.split('?');
        expect(path).toBe('/fractionne/analyse');
        expect(new URLSearchParams(search).get('session')).toBe('une sortie & été.gpx');
        expect(analysisBackPath('fractionne', `?${search}`)).toBe(analysisBackPath('fractionne', searchOf(analysis)));
        // Une autre sortie de départ : la liste de départ d'abord, puis l'analyse.
        const other = comparePagePath({ ...TABLE, file: 'z.gpx', table: false, from: origin });
        expect(compareAddressOf(searchOf(up(other)!))).toEqual({ ...START, activity: 'trail', from: origin });
        expect(up(up(other)!)).toBe(origin);
      }
    });

    it('session de l’analyse absente de son adresse : son analyse quand même', () => {
      expect(analysisOrigin('/course/analyse', '', 'course', 'a.gpx')).toBe('/course/analyse?session=a.gpx');
    });

    it('n’accepte comme retour qu’une analyse, réduite à ce qu’elle peut porter', () => {
      for (const bad of ['https://ailleurs.fr/course/analyse?session=a', '//ailleurs.fr/analyse?session=a', '/parametres?session=a', '/course/analyse', '/course/analyse?activite=x', '/tennis/analyse?session=a', '']) {
        expect(analysisAddress(bad)).toBeNull();
        expect(compareAddressOf(`?famille=course&depart=a&retour=${encodeURIComponent(bad)}`).from).toBeNull();
      }
      expect(analysisAddress('/course/analyse?session=a.gpx&autre=1')).toBe('/course/analyse?session=a.gpx');
    });

    it('adresse incomplète ou d’un sport qui ne se compare pas : la liste de départ', () => {
      expect(compareAddressOf('')).toEqual({ ...START, family: null });
      expect(compareAddressOf('?famille=voile&depart=a.gpx&avec=b.gpx&vue=tableau')).toEqual({ ...START, family: null });
      expect(compareAddressOf('?famille=velo&depart=a.gpx&avec=&avec=a.gpx')).toEqual({ ...START, family: 'velo', file: 'a.gpx' });
    });
  });

  it("l'accueil remonte au Profil (lot 238)", () => {
    expect(HOME_PATH).toBe('/accueil');
    expect(parentPage('/accueil', '')).toBe('/');
    expect(parentPage('/accueil/', '')).toBe('/');
  });

  it("l'analyse renvoie à la bibliothèque de sa famille", () => {
    expect(parentPage('/voile/analyse', '?session=a.gpx')).toBe('/voile');
    expect(parentPage('/course/analyse', '?session=b.gpx')).toBe('/course');
    expect(parentPage('/velo/analyse', '')).toBe('/velo');
    expect(parentPage('/fractionne/analyse', '?session=c.gpx')).toBe('/fractionne');
    expect(parentPage('/surf/analyse', '?session=d.gpx')).toBe('/surf');
  });

  it("l'analyse rend le filtre d'activité de la bibliothèque d'où l'on vient (lot 158)", () => {
    expect(parentPage('/course/analyse', '?session=b.gpx&activite=a-marche')).toBe('/course?activite=a-marche');
    expect(analysisPath('course', 'b.gpx', 'a-marche')).toBe('/course/analyse?session=b.gpx&activite=a-marche');
    expect(analysisPath('course', 'b.gpx', null)).toBe('/course/analyse?session=b.gpx');
    expect(analysisPath('course', null, 'a-marche')).toBe('/course/analyse');
  });

  it('activités récentes : remontent à l\'accueil ; une analyse ouverte de là y revient (lot 285b)', () => {
    expect(RECENT_PATH).toBe('/recentes');
    expect(parentPage('/recentes', '')).toBe(HOME_PATH);
    expect(parentPage('/recentes/', '')).toBe(HOME_PATH);
    const path = analysisPath('velo', 'b c.gpx', FROM_RECENT);
    expect(path).toBe('/velo/analyse?session=b%20c.gpx&depuis=recentes');
    const search = path.slice(path.indexOf('?'));
    expect(isFromRecent(search)).toBe(true);
    expect(parentPage('/velo/analyse', search)).toBe(RECENT_PATH);
    expect(analysisBackPath('velo', search)).toBe(RECENT_PATH);
    // Sans origine, ou depuis une bibliothèque filtrée : la bibliothèque, comme avant.
    expect(isFromRecent('?session=a.gpx&activite=a-marche')).toBe(false);
    expect(analysisBackPath('course', '?session=a.gpx&activite=a-marche')).toBe('/course?activite=a-marche');
    expect(analysisBackPath('surf', '')).toBe('/surf');
    // Une activité nommée « recentes » reste un filtre de bibliothèque.
    expect(analysisPath('course', 'a.gpx', 'recentes')).toBe('/course/analyse?session=a.gpx&activite=recentes');
  });

  it('liste filtrée sur un lieu : remonte au Profil ; une analyse ouverte de là y revient (lot 300)', () => {
    const list = recentSpotPath('Plage & Co', 'annee');
    expect(list).toBe('/recentes?lieu=Plage+%26+Co&periode=annee');
    const listSearch = list.slice(list.indexOf('?'));
    expect(parentPage('/recentes', listSearch)).toBe(PROFILE_PATH);
    expect(parentPage('/recentes', '')).toBe(HOME_PATH);
    expect(spotFilterOf(listSearch)).toEqual({ name: 'Plage & Co', period: 'annee' });
    const path = analysisPath('surf', 'a.gpx', { ...FROM_RECENT, lieu: 'Plage & Co', periode: 'annee' });
    const search = path.slice(path.indexOf('?'));
    expect(isFromRecent(search)).toBe(true);
    expect(analysisBackPath('surf', search)).toBe(list);
    expect(parentPage('/surf/analyse', search)).toBe(list);
  });

  it('carte des sorties : remonte au Profil ; une analyse et la liste sans trace ouvertes de là y reviennent telle qu\'on l\'a quittée (lot 345)', () => {
    expect(parentPage(MAP_PATH, '')).toBe(PROFILE_PATH);
    expect(parentPage(MAP_PATH, MAP_RESUME_PATH.slice(MAP_PATH.length))).toBe(PROFILE_PATH);
    expect(isMapResume(MAP_RESUME_PATH.slice(MAP_PATH.length))).toBe(true);
    expect(isMapResume('')).toBe(false);
    const path = analysisPath('voile', 'a.gpx', FROM_MAP);
    expect(path).toBe('/voile/analyse?session=a.gpx&depuis=carte');
    const search = path.slice(path.indexOf('?'));
    expect(isFromMap(search)).toBe(true);
    expect(isFromRecent(search)).toBe(false);
    expect(analysisBackPath('voile', search)).toBe(MAP_RESUME_PATH);
    expect(parentPage('/voile/analyse', search)).toBe(MAP_RESUME_PATH);
    // « Les voir » : la liste remonte à la carte, une analyse ouverte de la liste à la liste.
    const listSearch = TRACELESS_PATH.slice(RECENT_PATH.length);
    expect(TRACELESS_PATH).toBe('/recentes?sanstrace=1');
    expect(parentPage(RECENT_PATH, listSearch)).toBe(MAP_RESUME_PATH);
    const muscu = analysisPath('fractionne', 'm.gpx', { ...FROM_RECENT, sansTrace: true });
    expect(isTraceless(muscu.slice(muscu.indexOf('?')))).toBe(true);
    expect(analysisBackPath('fractionne', muscu.slice(muscu.indexOf('?')))).toBe(TRACELESS_PATH);
  });

  it("une analyse ouverte d'une sélection de la carte y revient, même sélection et même onglet ; la liste ramène à la carte (lot 378)", () => {
    const list = '?zone=rect%2C1.5%2C2%2C3%2C4&sans=velo&periode=trente&activite=a-marche+%C3%A9';
    const from = selectionOriginOf(`${list}&autre=1`);
    expect(from).toEqual({ page: 'selection', search: list.slice(1) });
    const path = analysisPath('course', 'a b.gpx', from);
    const search = path.slice(path.indexOf('?'));
    expect(new URLSearchParams(search).get('session')).toBe('a b.gpx');
    expect(isFromSelection(search)).toBe(true);
    expect(isFromMap(search) || isFromRecent(search)).toBe(false);
    expect(selectionOriginOf(search)).toEqual(from);
    expect(parentPage('/course/analyse', search)).toBe(`${SELECTION_PATH}${list}`);
    // Les semblables, et une famille changée en route : la même liste.
    const similar = analysisPath('velo', 'b.gpx', selectionOriginOf('?semblables=%C3%A9t%C3%A9+1.gpx'));
    expect(analysisBackPath('course', similar.slice(similar.indexOf('?')))).toBe(`${SELECTION_PATH}?semblables=%C3%A9t%C3%A9+1.gpx`);
    expect(parentPage(SELECTION_PATH, list)).toBe(MAP_RESUME_PATH);
    expect(isFromSelection('?session=a.gpx&depuis=carte')).toBe(false);
  });

  it('« Profil » reste allumé sur la carte des sorties (lot 345)', () => {
    expect(isProfileSubpage(MAP_PATH)).toBe(true);
    expect(isProfileSubpage(SELECTION_PATH)).toBe(true);
    expect(isProfileSubpage(RECENT_PATH)).toBe(false);
    expect(isProfileSubpage(HOME_PATH)).toBe(false);
    expect(isProfileSubpage('/course')).toBe(false);
  });

  it("une page de l'Entraînement remonte d'un cran, jusqu'à sa bibliothèque", () => {
    expect(parentPage('/fractionne/seances', '')).toBe('/fractionne');
    expect(parentPage('/fractionne/seances/editer', '?id=a')).toBe('/fractionne/seances');
    expect(parentPage('/fractionne/tests', '')).toBe('/fractionne');
    // Lot I du 25/10 : les tuiles des tests sont sous « Fractionné et tests ».
    expect(parentPage('/fractionne/tests/fc-max', '')).toBe('/fractionne/seances');
    expect(parentPage('/fractionne/tests/fc-repos', '')).toBe('/fractionne/seances');
    expect(parentPage('/fractionne/timer', '')).toBe('/fractionne');
    expect(parentPage('/fractionne/timer/editer', '?id=s1')).toBe('/fractionne/timer');
    expect(parentPage('/course/seances', '')).toBe(HOME_PATH);
  });

  it('une leçon des tutoriels remonte à leur liste, la liste à Réglages (lot 147)', () => {
    expect(parentPage('/tutoriels/enregistrer', '')).toBe('/tutoriels');
    expect(parentPage('/tutoriels/voile/', '')).toBe('/tutoriels');
    expect(parentPage('/tutoriels', '')).toBe('/parametres');
  });

  it('Enregistrer en mode Timer renvoie à la liste du Timer', () => {
    expect(parentPage('/enregistrer', '?minuterie=1')).toBe('/fractionne/timer');
    expect(parentPage('/enregistrer', '?activite=a-course')).toBe(PROFILE_PATH);
  });

  it("une bibliothèque renvoie à l'accueil, filtre compris", () => {
    for (const family of ['voile', 'course', 'velo', 'fractionne', 'surf']) expect(parentPage(`/${family}`, '')).toBe('/accueil');
    expect(parentPage('/course', '?activite=a-marche')).toBe('/accueil');
    expect(parentPage('/velo', '?vue=planifiees')).toBe('/accueil');
  });

  it("Planifier, les itinéraires et une adresse inconnue sous une famille renvoient à l'accueil", () => {
    for (const p of ['/itineraires', '/itineraires/liste', '/voile/autre']) expect(parentPage(p, '')).toBe('/accueil');
    expect(parentPage('/itineraires', '?itineraire=x')).toBe('/accueil');
  });

  it('Enregistrer, Réglages, Statistiques et toute autre page renvoient au Profil (lot 238)', () => {
    for (const p of ['/enregistrer', '/parametres', '/statistiques', '/inconnue']) expect(parentPage(p, '')).toBe('/');
  });

  it('les Statistiques remontent d\'un cran, la période gardée', () => {
    expect(parentPage('/statistiques', '?famille=voile&activite=kite&periode=annee')).toBe('/statistiques?famille=voile&periode=annee');
    expect(parentPage('/statistiques', '?famille=voile&activite=kite')).toBe('/statistiques?famille=voile');
    expect(parentPage('/statistiques', '?famille=voile&periode=annee')).toBe('/statistiques?periode=annee');
    expect(parentPage('/statistiques', '?famille=velo')).toBe('/statistiques');
    expect(parentPage('/statistiques', '?periode=annee')).toBe(PROFILE_PATH);
    expect(parentPage('/statistiques', '')).toBe(PROFILE_PATH);
  });

  it('une barre oblique finale ne change rien', () => {
    expect(parentPage('/voile/analyse/', '')).toBe('/voile');
    expect(parentPage('/statistiques/', '?famille=surf')).toBe('/statistiques');
  });
});

describe('ancienne adresse du Profil (lot 238)', () => {
  it('renvoie `/profil` à la racine, paramètres gardés', () => {
    expect(LEGACY_PROFILE_PATH).toBe('/profil');
    expect(legacyRedirect('/profil', '')).toBe('/');
    expect(legacyRedirect('/profil/', '?periode=annee')).toBe('/?periode=annee');
  });

  it('laisse toute autre adresse', () => {
    for (const p of ['/', '/accueil', '/parametres', '/profil/autre', '/profils']) expect(legacyRedirect(p, '')).toBeNull();
  });
});

describe('chemins de la bibliothèque et des analyses (lot 72)', () => {
  it("ouvre la bibliothèque d'une famille, filtrée sur une activité", () => {
    expect(libraryPath('voile')).toBe('/voile');
    expect(libraryPath('course', 'a-trail é')).toBe('/course?activite=a-trail%20%C3%A9');
  });

  it("ouvre l'analyse d'une famille, sur une session si elle est donnée", () => {
    expect(analysisPath('velo')).toBe('/velo/analyse');
    expect(analysisPath('surf', '2026-09-23 surf.gpx')).toBe('/surf/analyse?session=2026-09-23%20surf.gpx');
    expect(parentPage('/surf/analyse', '?session=x')).toBe('/surf');
  });

  it('range une session dans la famille de son calcul, une session à classer dans celle donnée', () => {
    expect(sessionFamily({ record: { sport: 'run-intervals' } }, 'course')).toBe('fractionne');
    expect(sessionFamily({ record: { sport: null } }, 'voile')).toBe('voile');
    expect(sessionFamily(undefined, 'velo')).toBe('velo');
  });
});

describe('liste triable d’une adresse (lot 386)', () => {
  const of = (address: string) => {
    const [pathname, search = ''] = address.split('?');
    return sortedListOf(pathname, search);
  };
  const zone = 'zone=c_43.1_5.9_200';

  it('rattache une analyse à la liste où son retour ramène', () => {
    const spot = recentSpotPath('Le Lac', 'annee');
    const cases: [string, string][] = [
      ['/voile', analysisPath('voile', 'a.gpx')],
      ['/course?activite=trail', analysisPath('course', 'a.gpx', 'trail')],
      [spot, analysisPath('velo', 'a.gpx', { ...FROM_RECENT, lieu: 'Le Lac', periode: 'annee' })],
      [TRACELESS_PATH, analysisPath('fractionne', 'a.gpx', { ...FROM_RECENT, sansTrace: true })],
      [`${SELECTION_PATH}?${zone}&activite=trail`, analysisPath('course', 'a.gpx', selectionOriginOf(zone))],
      [`${MAP_PATH}?${zone}`, analysisPath('course', 'a.gpx', FROM_MAP)],
    ];
    for (const [list, analysis] of cases) {
      expect(of(list)).not.toBeNull();
      expect(of(analysis)).toBe(of(list));
    }
    expect(of(MAP_RESUME_PATH)).toBe(of(MAP_PATH));
  });

  it('comparaison : son tri tient de la sortie de départ au tableau ; ouverte dans une analyse, celui de la liste de celle-ci', () => {
    const steps = [comparePagePath({ family: null }), comparePagePath({ family: 'course', activity: 'trail' }), comparePagePath({ family: 'course', file: 'a.gpx', others: ['b.gpx'], table: true })];
    expect(steps.map(of)).toEqual([COMPARE_PATH, COMPARE_PATH, COMPARE_PATH]);
    const from = analysisPath('course', 'a.gpx', selectionOriginOf(zone));
    expect(of(comparePagePath({ family: 'course', file: 'a.gpx', from }))).toBe(of(from));
    expect(of(comparePagePath({ family: 'course', file: 'z.gpx', from }))).toBe(COMPARE_PATH);
    // Ouverte d'une sélection, elle en garde les tris d'un bout à l'autre.
    const list = `${SELECTION_PATH}?semblables=a.gpx`;
    expect(of(comparePagePath({ from: list }))).toBe(of(list));
    expect(of(comparePagePath({ family: 'course', file: 'z.gpx', from: list }))).toBe(of(list));
    expect(of(comparePagePath({ from: mapSelectionPath('semblables=a.gpx') }))).toBe(MAP_PATH);
  });

  it('sépare les listes entre elles, et de toute autre page', () => {
    const lists = ['/voile', '/course', '/carte', `${SELECTION_PATH}?${zone}`, `${SELECTION_PATH}?semblables=a.gpx`,
      recentSpotPath('Le Lac', 'tout'), recentSpotPath('La Rade', 'tout'), TRACELESS_PATH].map(of);
    expect(new Set(lists).size).toBe(lists.length);
    for (const other of [PROFILE_PATH, HOME_PATH, RECENT_PATH, '/parametres?bloc=corbeille&famille=voile', '/statistiques', '/enregistrer', '/fractionne/seances']) {
      expect(of(other)).toBeNull();
    }
    expect(of(analysisPath('voile', 'a.gpx', FROM_RECENT))).toBeNull();
  });
});
