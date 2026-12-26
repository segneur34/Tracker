import { describe, expect, it } from 'vitest';
import { DEFAULT_ACTIVITIES } from '../core/activities';
import { EMPTY_RUNNER_PROFILE } from './athleteProfile';
import {
  SETTINGS_FORMAT,
  SETTINGS_VERSION,
  adoptedValues,
  alikeSettingsToRemember,
  answeredWithSeen,
  askedValues,
  buildSettingsFile,
  checkedValues,
  chooseSettings,
  cleanDeviceName,
  deviceFileName,
  freeDeviceName,
  importedSettingsFileName,
  isWritableSettingsFile,
  newestSettingsEntry,
  ownSettingsEntry,
  parseSettingsFile,
  serializeSettingsFile,
  settingsActivityCount,
  settingsEntryKey,
  settingsDiffer,
  settingsEntryName,
  settingsFileInfo,
  rawSettingsFingerprint,
  settingsFingerprint,
  settingsSignature,
  settingsToOffer,
  sortedSettingsFiles,
  withAnsweredSettings,
  type SettingsEntry,
} from './settingsFile';

const values = { 'tracker.sportSettings': { thresholds: { wingfoil: 9 } } };

describe('parseSettingsFile', () => {
  it('relit un fichier écrit, avec son appareil', () => {
    const file = buildSettingsFile(values, 1234, null, { id: 'abc', name: 'Téléphone' });
    expect(parseSettingsFile(serializeSettingsFile(file))).toEqual(file);
    expect(file.version).toBe(2);
  });

  it('écrit les tableaux de nombres sur une ligne, se relit pareil, et relit un fichier indenté d’avant (lot 80)', () => {
    const rich = { ...values, 'tracker.profile': { zones: [120, 140, 155, 170], poids: 72.5, noms: ['a', 'b'] }, 'tracker.nav': [[1, 2], [3]] };
    const file = buildSettingsFile(rich, 1234, null, { id: 'abc', name: 'Téléphone' });
    const text = serializeSettingsFile(file);
    expect(text).toContain('"zones": [120,140,155,170],\n');
    expect(text).toContain('"noms": [\n');
    expect(text.endsWith('\n')).toBe(true);
    expect(parseSettingsFile(text)).toEqual(file);
    const old = `${JSON.stringify(file, null, 2)}\n`;
    expect(parseSettingsFile(old)).toEqual(parseSettingsFile(text));
    expect(serializeSettingsFile(parseSettingsFile(old)!)).toBe(text);
  });

  it("relit l'ancien reglages.json (version 1), sans appareil", () => {
    const old = JSON.stringify({ format: SETTINGS_FORMAT, version: 1, savedAt: 5, values });
    expect(parseSettingsFile(old)).toEqual({ format: SETTINGS_FORMAT, version: 1, savedAt: 5, device: null, values });
  });

  it('écarte un appareil abîmé, et nettoie son nom', () => {
    const read = (device: unknown) => parseSettingsFile(JSON.stringify({ format: SETTINGS_FORMAT, version: 2, savedAt: 5, device, values }))?.device;
    expect(read({ id: '', name: 'PC' })).toBeNull();
    expect(read({ id: 'x', name: '   ' })).toBeNull();
    expect(read('PC')).toBeNull();
    expect(read({ id: 'x', name: '  PC   du   bureau ' })).toEqual({ id: 'x', name: 'PC du bureau' });
  });

  it('rend `null` pour un fichier absent, illisible ou d\'un autre format', () => {
    expect(parseSettingsFile(null)).toBeNull();
    expect(parseSettingsFile('{')).toBeNull();
    expect(parseSettingsFile(JSON.stringify({ format: 'autre', version: 1, savedAt: 1, values: {} }))).toBeNull();
    expect(parseSettingsFile(JSON.stringify({ format: SETTINGS_FORMAT, version: 1, values: {} }))).toBeNull();
  });
});

describe('buildSettingsFile', () => {
  it('garde les clés inconnues du fichier précédent, et écrit toujours la version de cette application (lot 242-3)', () => {
    const previous = { format: SETTINGS_FORMAT, version: SETTINGS_VERSION, savedAt: 1, device: null, values: { 'tracker.futur': 1 } } as const;
    const file = buildSettingsFile(values, 2, previous);
    expect(file.values).toEqual({ 'tracker.futur': 1, ...values });
    expect(file.version).toBe(SETTINGS_VERSION);
  });

  it('aucune version écrite ne dépasse la constante, quel que soit le fichier précédent', () => {
    for (const version of [1, SETTINGS_VERSION, SETTINGS_VERSION + 1, 99]) {
      const previous = { format: SETTINGS_FORMAT, version, savedAt: 1, device: null, values: {} } as const;
      expect(buildSettingsFile(values, 2, previous).version).toBe(SETTINGS_VERSION);
    }
    expect(buildSettingsFile(values, 2).version).toBe(SETTINGS_VERSION);
  });

  it('un fichier d’une version plus récente se lit, mais n’est pas réinscriptible', () => {
    const future = parseSettingsFile(JSON.stringify({ format: SETTINGS_FORMAT, version: SETTINGS_VERSION + 5, savedAt: 1, values: { 'tracker.futur': { x: 1 } } }));
    expect(future?.values['tracker.futur']).toEqual({ x: 1 });
    expect(isWritableSettingsFile(future!)).toBe(false);
    expect(isWritableSettingsFile(buildSettingsFile(values, 1))).toBe(true);
    expect(isWritableSettingsFile({ version: 1 })).toBe(true);
  });
});

describe('chooseSettings', () => {
  const folder = buildSettingsFile(values, 1000);

  it('reprend le dossier sur un appareil sans réglage daté', () => {
    expect(chooseSettings(null, folder)).toBe('folder');
  });

  it('retient le plus récent des deux', () => {
    expect(chooseSettings(500, folder)).toBe('folder');
    expect(chooseSettings(2000, folder)).toBe('local');
    expect(chooseSettings(1000, folder)).toBe('same');
  });

  it('écrit les réglages de l\'appareil dans un dossier qui n\'en a pas', () => {
    expect(chooseSettings(null, null)).toBe('local');
    expect(chooseSettings(1000, null)).toBe('local');
  });
});

describe('settingsSignature', () => {
  const settings = {
    activities: [{ id: 'voile' }],
    moduleActivity: { voile: 'wingfoil' },
    recordActivity: 'voile',
    thresholds: { wingfoil: 9 },
  };
  const signature = settingsSignature({ 'tracker.sportSettings': settings, 'tracker.runnerProfile': { me: { weightKg: 70 } } });

  it('ignore les choix retenus : activité du module, ancienne clé du support, activité à enregistrer, dernière séance du compteur', () => {
    const reopened = {
      ...settings, moduleActivity: { voile: 'kite', course: 'course' }, recordActivity: 'course', sport: 'kite',
      lastIntervalWorkout: { reps: 8, workS: 30, restS: 30 },
    };
    expect(settingsSignature({ 'tracker.sportSettings': reopened, 'tracker.runnerProfile': { me: { weightKg: 70 } } })).toBe(signature);
  });

  it('change avec un vrai réglage, de support, de coureur ou une séance gardée', () => {
    const changed = { ...settings, thresholds: { wingfoil: 10 } };
    expect(settingsSignature({ 'tracker.sportSettings': changed, 'tracker.runnerProfile': { me: { weightKg: 70 } } })).not.toBe(signature);
    const preset = { ...settings, intervalPresets: [{ id: 's1', name: 'Pyramide', workout: { reps: 8, workS: 30, restS: 30 } }] };
    expect(settingsSignature({ 'tracker.sportSettings': preset, 'tracker.runnerProfile': { me: { weightKg: 70 } } })).not.toBe(signature);
    expect(settingsSignature({ 'tracker.sportSettings': settings, 'tracker.runnerProfile': { me: { weightKg: 71 } } })).not.toBe(signature);
  });

  it('tient un appareil sans réglage de support', () => {
    expect(settingsSignature({})).toBe('{}');
  });
});

describe('appareils et noms de fichier', () => {
  it("tire le nom du fichier du nom de l'appareil", () => {
    expect(deviceFileName('Téléphone')).toBe('telephone.json');
    expect(deviceFileName('PC')).toBe('pc.json');
    expect(deviceFileName('Téléphone de Léa (bœuf)')).toBe('telephone-de-lea-boeuf.json');
    expect(deviceFileName('!!!')).toBe('appareil.json');
  });

  it('nettoie un nom saisi', () => {
    expect(cleanDeviceName('  Mon   PC ')).toBe('Mon PC');
    expect(cleanDeviceName('x'.repeat(60))).toHaveLength(40);
  });

  it('donne un nom libre quand un autre appareil porte déjà le sien', () => {
    expect(freeDeviceName('Téléphone', new Set(['pc.json']))).toBe('Téléphone');
    expect(freeDeviceName('Téléphone', new Set(['telephone.json']))).toBe('Téléphone 2');
    expect(freeDeviceName('Téléphone', new Set(['telephone.json', 'telephone-2.json']))).toBe('Téléphone 3');
  });

  const entry = (fileName: string, savedAt: number, device: { id: string; name: string } | null): SettingsEntry =>
    ({ fileName, file: buildSettingsFile(values, savedAt, null, device) });
  const phone = entry('telephone.json', 3000, { id: 'tel', name: 'Téléphone' });
  const pc = entry('pc.json', 2000, { id: 'pc', name: 'PC' });
  const friend = entry('lea.json', 4000, null);

  it("retrouve le fichier de l'appareil à son identifiant, pas à son nom", () => {
    expect(ownSettingsEntry([phone, pc, friend], 'pc')).toBe(pc);
    const sameName = entry('telephone.json', 1000, { id: 'autre', name: 'Téléphone' });
    expect(ownSettingsEntry([sameName], 'tel')).toBeNull();
  });

  it('montre un fichier comme Réglages › Mémoire : nom, date, activités, et s’il est celui de l’appareil (lot 113)', () => {
    expect(settingsFileInfo(phone, 'tel')).toEqual({
      fileName: 'telephone.json', name: 'Téléphone', savedAt: 3000, activityCount: settingsActivityCount(phone.file), own: true,
    });
    expect(settingsFileInfo(friend, 'tel')).toMatchObject({ name: 'lea', own: false });
  });

  it('range la liste : le fichier de l’appareil en tête, puis du plus récent au plus ancien (lot 113)', () => {
    expect(sortedSettingsFiles([pc, friend, phone], 'pc').map((f) => f.fileName)).toEqual(['pc.json', 'lea.json', 'telephone.json']);
    expect(sortedSettingsFiles([], 'pc')).toEqual([]);
  });

  it('désigne le plus récent, pour un appareil neuf', () => {
    expect(newestSettingsEntry([phone, pc, friend])).toBe(friend);
    expect(newestSettingsEntry([])).toBeNull();
  });

  it('nomme un fichier par son appareil, sinon par son nom de fichier', () => {
    expect(settingsEntryName(phone)).toBe('Téléphone');
    expect(settingsEntryName(friend)).toBe('lea');
  });

  it("compte les activités, celles du premier lancement sans liste rangée", () => {
    expect(settingsActivityCount(phone.file)).toBe(DEFAULT_ACTIVITIES.length);
    const two = buildSettingsFile({ 'tracker.sportSettings': { activities: DEFAULT_ACTIVITIES.slice(0, 2) } }, 1);
    expect(settingsActivityCount(two)).toBe(2);
  });

  it("reconnaît un fichier à son appareil, même renommé, sinon à son nom de fichier", () => {
    const renamed = entry('telephone-de-lea.json', 5000, { id: 'tel', name: 'Téléphone de Léa' });
    expect(settingsEntryKey(renamed)).toBe(settingsEntryKey(phone));
    expect(settingsEntryKey(friend)).toBe(settingsEntryKey(entry('LEA.json', 1, null)));
    expect(settingsEntryKey(friend)).not.toBe(settingsEntryKey(pc));
  });

  describe('bandeau des réglages (lot 242-3)', () => {
    const other = (thresholds: Record<string, number>, savedAt = 5000, extra: Record<string, unknown> = {}): SettingsEntry => ({
      fileName: 'telephone.json',
      file: buildSettingsFile({ 'tracker.sportSettings': { thresholds, ...extra } }, savedAt, null, { id: 'tel', name: 'Téléphone' }),
    });
    const mine = { 'tracker.sportSettings': { thresholds: { wingfoil: 9 } } };

    it('ne propose pas des réglages identiques, même jamais répondus', () => {
      expect(settingsToOffer([pc, other({ wingfoil: 9 })], 'pc', mine, {})).toEqual([]);
    });

    it("ne tient compte ni de l'ordre des clés ni des choix retenus", () => {
      const reordered = { 'tracker.sportSettings': { moduleActivity: { voile: 'kite' }, thresholds: { wingfoil: 9 } } };
      expect(settingsDiffer(reordered, { 'tracker.sportSettings': { thresholds: { wingfoil: 9 }, recordActivity: 'wing' } })).toBe(false);
      expect(settingsFingerprint(reordered)).toBe(settingsFingerprint(mine));
      const twoKeys = (a: number, b: number, swap: boolean) => ({ 'tracker.sportSettings': { thresholds: swap ? { surf: b, wingfoil: a } : { wingfoil: a, surf: b } } });
      expect(settingsDiffer(twoKeys(9, 3, true), twoKeys(9, 3, false))).toBe(false);
      expect(settingsFingerprint(twoKeys(9, 3, true))).toBe(settingsFingerprint(twoKeys(9, 3, false)));
    });

    it('propose des réglages différents, jamais répondus, le plus récent en tête', () => {
      const tablet: SettingsEntry = { fileName: 'tablette.json', file: buildSettingsFile({ 'tracker.sportSettings': { thresholds: { wingfoil: 7 } } }, 9000, null, { id: 'tab', name: 'Tablette' }) };
      const changed = other({ wingfoil: 12 });
      expect(settingsToOffer([pc, changed, tablet], 'pc', mine, {})).toEqual([tablet, changed]);
    });

    it("ne propose jamais le fichier de l'appareil, même différent", () => {
      const own: SettingsEntry = { fileName: 'pc.json', file: buildSettingsFile({ 'tracker.sportSettings': { thresholds: { wingfoil: 4 } } }, 1, null, { id: 'pc', name: 'PC' }) };
      expect(settingsToOffer([own], 'pc', mine, {})).toEqual([]);
    });

    it('gardés et inchangés là-bas : plus de bandeau, même si les miens changent', () => {
      const theirs = other({ wingfoil: 12 });
      const answered = withAnsweredSettings({}, [theirs]);
      expect(settingsToOffer([pc, theirs], 'pc', mine, answered)).toEqual([]);
      const mineChanged = { 'tracker.sportSettings': { thresholds: { wingfoil: 6 } } };
      expect(settingsToOffer([pc, theirs], 'pc', mineChanged, answered)).toEqual([]);
      // Ouvrir une session ou choisir l'activité d'un enregistrement là-bas n'est pas changer un réglage.
      const reopened = other({ wingfoil: 12 }, 8000, { moduleActivity: { voile: 'kite' } });
      expect(settingsToOffer([pc, reopened], 'pc', mine, answered)).toEqual([]);
    });

    it('gardés puis changés là-bas : le bandeau revient', () => {
      const answered = withAnsweredSettings({}, [other({ wingfoil: 12 })]);
      const changedAgain = other({ wingfoil: 14 }, 8000);
      expect(settingsToOffer([pc, changedAgain], 'pc', mine, answered)).toEqual([changedAgain]);
    });

    it("relit l'ancienne liste des fichiers vus : un fichier vu est tenu pour répondu tel qu'il est", () => {
      const theirs = other({ wingfoil: 12 });
      const merged = answeredWithSeen(null, new Set([settingsEntryKey(theirs)]), [pc, theirs]);
      expect(merged).toEqual({ [settingsEntryKey(theirs)]: settingsFingerprint(theirs.file.values) });
      expect(settingsToOffer([pc, theirs], 'pc', mine, merged)).toEqual([]);
      expect(settingsToOffer([pc, other({ wingfoil: 14 })], 'pc', mine, merged)).toHaveLength(1);
      // Une réponse déjà retenue prime sur l'ancienne liste.
      expect(answeredWithSeen({ [settingsEntryKey(theirs)]: 'x' }, new Set([settingsEntryKey(theirs)]), [theirs])).toEqual({ [settingsEntryKey(theirs)]: 'x' });
      // Sans ancienne liste, un fichier jamais répondu et différent est proposé.
      expect(settingsToOffer([pc, theirs], 'pc', mine, answeredWithSeen(null, null, [pc, theirs]))).toEqual([theirs]);
    });

    describe('ce qui ne compte pas comme une différence (lot 294)', () => {
      const sport = (s: Record<string, unknown>) => ({ 'tracker.sportSettings': s });

      it('une valeur par défaut présente d’un côté, absente de l’autre : null, table vide', () => {
        expect(settingsDiffer(sport({ thresholds: { wingfoil: 9 }, speedRanges: {} }), sport({ thresholds: { wingfoil: 9 } }))).toBe(false);
        expect(settingsDiffer(sport({ thresholds: {} }), sport({}))).toBe(false);
        expect(settingsDiffer(sport({ bikeWeights: { cycling: null } }), sport({}))).toBe(false);
        // Champ neuf du profil, rangé à null par une version, absent chez l'autre.
        const profile = (extra: Record<string, unknown>) => ({ 'tracker.runnerProfile': { me: { name: 'Léa', weightKg: 60, ...extra } } });
        expect(settingsDiffer(profile({ favoriteActivityId: null }), profile({}))).toBe(false);
        expect(rawSettingsFingerprint(profile({ favoriteActivityId: null, nouveau: null }))).toBe(rawSettingsFingerprint(profile({})));
      });

      it('la tenue : versions de la liste d’activités et des pré-réglages, ancienne allure par support', () => {
        const bare = sport({ thresholds: { wingfoil: 9 } });
        const kept = sport({ thresholds: { wingfoil: 9 }, presetsVersion: 5, activitiesVersion: 11, referenceSpeeds: { wingfoil: 7 } });
        expect(settingsDiffer(kept, bare)).toBe(false);
        expect(settingsDiffer(bare, kept)).toBe(false);
        expect(settingsFingerprint(kept)).toBe(settingsFingerprint(bare));
      });

      it('une liste d’activités absente vaut celle du premier lancement', () => {
        expect(settingsDiffer(sport({ activities: DEFAULT_ACTIVITIES }), sport({}))).toBe(false);
        expect(settingsDiffer(sport({ activities: DEFAULT_ACTIVITIES.slice(1) }), sport({}))).toBe(true);
        // Ici, des réglages jamais écrits valent leurs défauts.
        expect(settingsDiffer(sport({ presetsVersion: 5, moduleActivity: { voile: 'kite' } }), {})).toBe(false);
        expect(settingsDiffer({ 'tracker.runnerProfile': { me: {} } }, {})).toBe(false);
        expect(settingsDiffer(sport({ thresholds: { wingfoil: 9 } }), {})).toBe(true);
      });

      it('un vrai réglage compte toujours, une liste vide aussi', () => {
        expect(settingsDiffer(sport({ thresholds: { wingfoil: 9 } }), sport({ thresholds: { wingfoil: 8 } }))).toBe(true);
        expect(settingsDiffer(sport({ liveFields: { wingfoil: [] } }), sport({}))).toBe(true);
        expect(settingsDiffer(sport({ cadence: { running: false } }), sport({}))).toBe(true);
      });

      it('ce qui passe sans question, et un réglage que l’application ne connaît pas ou plus (lot 361)', () => {
        const theirs = {
          ...sport({
            thresholds: { wingfoil: 9 }, gearGroups: { wingfoil: [] }, hrZoneLines: { running: true }, intervalPresets: [], timerPresets: [],
            fitnessTests: { vo2max: { effortS: 720 } }, textScales: { voile: 2 }, navHoldMs: 900,
          }),
          'tracker.runnerProfile': { me: { ...EMPTY_RUNNER_PROFILE, name: 'Autre', weightKg: 80 } },
        };
        const mine = { ...sport({ thresholds: { wingfoil: 9 } }), 'tracker.runnerProfile': { me: { ...EMPTY_RUNNER_PROFILE, name: 'Léa' } } };
        expect(settingsDiffer(theirs, mine)).toBe(false);
        expect(settingsDiffer(mine, theirs)).toBe(false);
      });

      it('les deux côtés remis à la version de l’application avant de se comparer', () => {
        // Remise simulée : une ancienne version de liste devient la nouvelle.
        const upgrade = (s: Record<string, unknown>) => (s.activitiesVersion === 1 ? { ...s, activitiesVersion: 2, thresholds: { wingfoil: 9 } } : s);
        const old = sport({ activitiesVersion: 1 });
        const current = sport({ activitiesVersion: 2, thresholds: { wingfoil: 9 } });
        expect(settingsDiffer(old, current)).toBe(true);
        expect(settingsDiffer(old, current, upgrade)).toBe(false);
        expect(settingsDiffer(current, old, upgrade)).toBe(false);
        // Une remise qui lève laisse les réglages tels quels.
        expect(settingsDiffer(old, current, () => { throw new Error('forme inattendue'); })).toBe(true);
      });
    });

    describe('réponse retenue (lot 294)', () => {
      const other = (sportSettings: Record<string, unknown>, extra: Partial<SettingsEntry['file']> = {}): SettingsEntry => ({
        fileName: 'telephone.json',
        file: { ...buildSettingsFile({ 'tracker.sportSettings': sportSettings }, 5000, null, { id: 'tel', name: 'Téléphone' }), ...extra },
      });
      const mine = { 'tracker.sportSettings': { thresholds: { wingfoil: 9 } } };

      it('une réponse d’avant le lot 294 (une seule empreinte) reste reconnue', () => {
        const theirs = other({ thresholds: { wingfoil: 12 } });
        // Empreinte de ces réglages telle que la version d'avant la retenait.
        const answered = { [settingsEntryKey(theirs)]: 's9i45k-cmvqq2-1k' };
        expect(settingsToOffer([theirs], 'pc', mine, answered)).toEqual([]);
        expect(settingsToOffer([other({ thresholds: { wingfoil: 14 } })], 'pc', mine, answered)).toHaveLength(1);
      });

      it('tient quand l’autre appareil récrit les mêmes réglages autrement (sa mise à jour, une table vidée, la tenue)', () => {
        const upgrade = (s: Record<string, unknown>) => (s.activitiesVersion === 1 ? { ...s, activitiesVersion: 2, thresholds: { ...(s.thresholds as object), surf: 3 } } : s);
        const before = other({ thresholds: { wingfoil: 12 }, activitiesVersion: 1 });
        const answered = withAnsweredSettings({}, [before], upgrade);
        const rewritten = other({ thresholds: { wingfoil: 12, surf: 3 }, activitiesVersion: 2, speedRanges: {}, presetsVersion: 5 });
        expect(settingsToOffer([rewritten], 'pc', mine, answered, upgrade)).toEqual([]);
        // Un vrai changement là-bas change les deux empreintes.
        const changed = other({ thresholds: { wingfoil: 13, surf: 3 }, activitiesVersion: 2 });
        expect(settingsToOffer([changed], 'pc', mine, answered, upgrade)).toEqual([changed]);
      });

      it('tient quand cette application change de version (empreinte des réglages tels qu’écrits)', () => {
        const theirs = other({ thresholds: { wingfoil: 12 } });
        const answered = withAnsweredSettings({}, [theirs]);
        // La version suivante lit autrement les mêmes réglages (remise qui ajoute un réglage) : la réponse tient.
        const nextVersion = (s: Record<string, unknown>) => ({ ...s, longPressMs: 2500 });
        expect(settingsToOffer([theirs], 'pc', mine, answered, nextVersion)).toEqual([]);
      });
    });

    describe('une différence déjà répondue ne revient pas à chaque synchronisation (lot 303)', () => {
      // Forme des vrais fichiers du 08/12 : l'ordinateur a pris les réglages du téléphone, puis en diffère par une
      // activité de la liste et une charge portée ; le téléphone a répondu « Garder les miens ». Le profil, qui passe sans
      // question depuis le lot 361, y diffère aussi.
      const wing = { id: 'wingfoil', name: 'Wing', base: 'wingfoil', color: '#004aad' };
      const rest = DEFAULT_ACTIVITIES.slice(1);
      const settings = (activities: unknown[], loadKg: number, extra: Record<string, unknown> = {}, longPressMs = 1800) => ({
        'tracker.sportSettings': {
          activities, thresholds: { wingfoil: 9, running: 2 }, carriedLoads: { running: loadKg }, longPressMs, activitiesVersion: 11, presetsVersion: 5, ...extra,
        },
        'tracker.runnerProfile': { me: { ...EMPTY_RUNNER_PROFILE, name: 'Léa', weightKg: loadKg } },
      });
      const phoneValues = settings([wing, ...rest], 60, { moduleActivity: { voile: 'wingfoil' } });
      const pcValues = settings(rest, 64, { moduleActivity: { voile: 'a-bateau' } });
      const pcTaken = buildSettingsFile(phoneValues, 6000, null, { id: 'pc', name: 'PC' }, 'tel');
      const pcFile = buildSettingsFile(pcValues, 7000, pcTaken, { id: 'pc', name: 'PC' });
      const pcEntry = (values: Record<string, unknown>): SettingsEntry =>
        ({ fileName: 'pc.json', file: buildSettingsFile(values, 9000, pcFile, { id: 'pc', name: 'PC' }) });
      const kept = withAnsweredSettings({}, [{ fileName: 'pc.json', file: pcFile }]);

      it('proposé une fois, puis tenu pour répondu', () => {
        expect(settingsToOffer([{ fileName: 'pc.json', file: pcFile }], 'tel', phoneValues, {})).toHaveLength(1);
        expect(settingsToOffer([{ fileName: 'pc.json', file: pcFile }], 'tel', phoneValues, kept)).toEqual([]);
      });

      it('l’autre appareil change un réglage où les deux s’accordent : pas de bandeau', () => {
        // Appui long changé des deux côtés, le même : la charge et la liste diffèrent toujours, comme à la réponse.
        const phonePress = settings([wing, ...rest], 60, { moduleActivity: { voile: 'wingfoil' } }, 2600);
        const pcPress = pcEntry(settings(rest, 64, {}, 2600));
        expect(settingsToOffer([pcPress], 'tel', phonePress, kept)).toEqual([]);
        // Un seuil mis des deux côtés à la même valeur, et un choix retenu changé là-bas.
        const sameThreshold = (base: Record<string, unknown>) => ({
          ...base, 'tracker.sportSettings': { ...(base['tracker.sportSettings'] as object), thresholds: { wingfoil: 10, running: 2 } },
        });
        const pcThreshold = pcEntry({ ...sameThreshold(pcValues), 'tracker.sportSettings': { ...sameThreshold(pcValues)['tracker.sportSettings'], moduleActivity: { voile: 'surf' } } });
        expect(settingsToOffer([pcThreshold], 'tel', sameThreshold(phoneValues), kept)).toEqual([]);
        // Une différence répondue rendue égale là-bas : rien de neuf à prendre non plus.
        expect(settingsToOffer([pcEntry(settings(rest, 60))], 'tel', phoneValues, kept)).toEqual([]);
      });

      it('un réglage changé ici seulement ne le fait pas revenir non plus', () => {
        // Le téléphone change son appui long ; l'ordinateur, lui, a changé autre chose (la charge, rendue égale).
        const phoneChanged = settings([wing, ...rest], 60, {}, 3000);
        expect(settingsToOffer([pcEntry(settings(rest, 60))], 'tel', phoneChanged, kept)).toEqual([]);
      });

      it('un vrai changement là-bas, différent d’ici, est proposé', () => {
        // Le réglage déjà différent change encore.
        expect(settingsToOffer([pcEntry(settings(rest, 66))], 'tel', phoneValues, kept)).toHaveLength(1);
        // Un réglage où les deux s'accordaient devient différent.
        expect(settingsToOffer([pcEntry(settings(rest, 64, { thresholds: { wingfoil: 9, running: 3 } }))], 'tel', phoneValues, kept)).toHaveLength(1);
        // Un réglage neuf là-bas, absent ici.
        expect(settingsToOffer([pcEntry(settings(rest, 64, { bikeWeights: { 'a-route': 8 } }))], 'tel', phoneValues, kept)).toHaveLength(1);
        // Un réglage effacé là-bas (retour au défaut), qui reste réglé ici.
        expect(settingsToOffer([pcEntry({ ...pcValues, 'tracker.sportSettings': { activities: rest, thresholds: { wingfoil: 9 } } })], 'tel', phoneValues, kept)).toHaveLength(1);
      });

      it('une réponse d’avant le lot 303 (empreintes seules) : tout changement là-bas fait revenir le bandeau, comme avant', () => {
        const old = { [settingsEntryKey({ fileName: 'pc.json', file: pcFile })]: settingsFingerprint(pcFile.values) };
        expect(settingsToOffer([{ fileName: 'pc.json', file: pcFile }], 'tel', phoneValues, old)).toEqual([]);
        expect(settingsToOffer([pcEntry(settings(rest, 64, {}, 2600))], 'tel', settings([wing, ...rest], 60, {}, 2600), old)).toHaveLength(1);
      });
    });

    it('retient tels quels les réglages identiques pas encore répondus (lot 294)', () => {
      const mine = { 'tracker.sportSettings': { thresholds: { wingfoil: 9 } } };
      const same: SettingsEntry = { fileName: 'telephone.json', file: buildSettingsFile({ 'tracker.sportSettings': { thresholds: { wingfoil: 9 }, presetsVersion: 5 } }, 5000, null, { id: 'tel', name: 'Téléphone' }) };
      const other: SettingsEntry = { fileName: 'tablette.json', file: buildSettingsFile({ 'tracker.sportSettings': { thresholds: { wingfoil: 4 } } }, 5000, null, { id: 'tab', name: 'Tablette' }) };
      const own: SettingsEntry = { fileName: 'pc.json', file: buildSettingsFile(mine, 5000, null, { id: 'pc', name: 'PC' }) };
      expect(alikeSettingsToRemember([own, same, other], 'pc', mine, {})).toEqual([same]);
      const answered = withAnsweredSettings({}, [same]);
      expect(alikeSettingsToRemember([own, same, other], 'pc', mine, answered)).toEqual([]);
      // Ensuite, un réglage changé ici ne le fait pas proposer.
      expect(settingsToOffer([same], 'pc', { 'tracker.sportSettings': { thresholds: { wingfoil: 6 } } }, answered)).toEqual([]);
    });

    describe('réglages pris d’un autre appareil (lot 294)', () => {
      const phoneSettings = { 'tracker.sportSettings': { thresholds: { wingfoil: 9 } } };

      it('le fichier dit de qui ils viennent, et le garde aux écritures suivantes', () => {
        const taken = buildSettingsFile(phoneSettings, 6000, null, { id: 'pc', name: 'PC' }, 'tel');
        expect(taken.source).toEqual({ device: 'tel', fingerprint: rawSettingsFingerprint(phoneSettings) });
        expect(parseSettingsFile(serializeSettingsFile(taken))?.source).toEqual(taken.source);
        expect(buildSettingsFile(phoneSettings, 7000, taken, { id: 'pc', name: 'PC' }).source).toEqual(taken.source);
        expect(buildSettingsFile(phoneSettings, 7000, taken, { id: 'pc', name: 'PC' }, null).source).toBeUndefined();
        expect(buildSettingsFile(phoneSettings, 7000).source).toBeUndefined();
        expect(parseSettingsFile(serializeSettingsFile(buildSettingsFile(phoneSettings, 7000)))).not.toHaveProperty('source');
      });

      it('un réglage changé ensuite : le fichier ne dit plus venir d’un autre appareil ; un choix retenu n’y change rien (lot 309)', () => {
        const taken = buildSettingsFile(phoneSettings, 6000, null, { id: 'pc', name: 'PC' }, 'tel');
        const changed = { 'tracker.sportSettings': { thresholds: { wingfoil: 14 } } };
        const after = buildSettingsFile(changed, 7000, taken, { id: 'pc', name: 'PC' });
        expect(after).not.toHaveProperty('source');
        // Remis comme avant : la mention ne revient pas.
        expect(buildSettingsFile(phoneSettings, 8000, after, { id: 'pc', name: 'PC' })).not.toHaveProperty('source');
        const sameSettings = { 'tracker.sportSettings': { thresholds: { wingfoil: 9 }, moduleActivity: { voile: 'wingfoil' } } };
        expect(buildSettingsFile(sameSettings, 7000, taken, { id: 'pc', name: 'PC' }).source).toEqual(taken.source);
      });

      it('une pièce, une séance ou un poids passés depuis : encore pris de lui, l’empreinte refaite pour une application d’avant (lot 361)', () => {
        const taken = buildSettingsFile(phoneSettings, 6000, null, { id: 'pc', name: 'PC' }, 'tel');
        const merged = {
          'tracker.sportSettings': { thresholds: { wingfoil: 9 }, gearGroups: { running: [{ id: 'g', name: 'Chaussures', items: [] }] } },
          'tracker.runnerProfile': { me: { weightKg: 70 } },
        };
        const after = buildSettingsFile(merged, 6000, taken, { id: 'pc', name: 'PC' }, undefined, { 'profil/me/weightKg': { at: 5 } });
        expect(after.source).toEqual({ device: 'tel', fingerprint: rawSettingsFingerprint(merged) });
        expect(parseSettingsFile(serializeSettingsFile(after))).toEqual(after);
        const pcFile: SettingsEntry = { fileName: 'pc.json', file: after };
        expect(settingsToOffer([pcFile], 'tel', { 'tracker.sportSettings': { thresholds: { wingfoil: 11 } } }, {})).toEqual([]);
        // Un réglage à question changé en même temps : il n'est plus pris de lui.
        const both = { ...merged, 'tracker.sportSettings': { ...merged['tracker.sportSettings'], thresholds: { wingfoil: 14 } } };
        expect(buildSettingsFile(both, 7000, taken, { id: 'pc', name: 'PC' })).not.toHaveProperty('source');
      });

      it('jamais proposés à l’appareil d’où ils viennent tant qu’ils n’ont pas changé, même s’il a changé les siens depuis', () => {
        const pcFile: SettingsEntry = { fileName: 'pc.json', file: buildSettingsFile(phoneSettings, 6000, null, { id: 'pc', name: 'PC' }, 'tel') };
        const phoneNow = { 'tracker.sportSettings': { thresholds: { wingfoil: 11 } } };
        expect(settingsToOffer([pcFile], 'tel', phoneNow, {})).toEqual([]);
        // Un autre appareil, lui, se les voit proposer.
        expect(settingsToOffer([pcFile], 'tablette', phoneNow, {})).toEqual([pcFile]);
        // L'ordinateur change un réglage ensuite : proposé au téléphone.
        const changed = { 'tracker.sportSettings': { thresholds: { wingfoil: 14 } } };
        const pcChanged: SettingsEntry = { fileName: 'pc.json', file: buildSettingsFile(changed, 8000, pcFile.file, { id: 'pc', name: 'PC' }) };
        expect(settingsToOffer([pcChanged], 'tel', phoneNow, {})).toEqual([pcChanged]);
      });
    });
  });

  it("range un fichier importé sous le nom de son appareil, sans écraser celui d'un autre", () => {
    const tablet = buildSettingsFile(values, 6000, null, { id: 'tab', name: 'Tablette' });
    expect(importedSettingsFileName(tablet, 'n-importe.json', [pc, phone], new Set(['pc.json', 'telephone.json']))).toBe('tablette.json');
    const otherPhone = buildSettingsFile(values, 6000, null, { id: 'tel-2', name: 'Téléphone' });
    expect(importedSettingsFileName(otherPhone, 'telephone.json', [pc, phone], new Set(['pc.json', 'telephone.json']))).toBe('telephone-2.json');
  });

  it("remplace le fichier du même appareil, même rangé sous un autre nom", () => {
    const newerPhone = buildSettingsFile(values, 9000, null, { id: 'tel', name: 'Téléphone de Léa' });
    expect(importedSettingsFileName(newerPhone, 'x.json', [pc, phone], new Set(['pc.json', 'telephone.json']))).toBe('telephone.json');
  });

  it("nomme un fichier sans appareil d'après le fichier choisi", () => {
    const old = buildSettingsFile(values, 1000);
    expect(importedSettingsFileName(old, 'Réglages Léa.json', [], new Set())).toBe('reglages-lea.json');
    expect(importedSettingsFileName(old, 'reglages-lea.JSON', [], new Set(['reglages-lea.json']))).toBe('reglages-lea-2.json');
  });
});

describe('askedValues, « Prendre ceux de … » du bandeau (lot 361)', () => {
  const extra = { id: 'a-essai', name: 'Essai', base: 'running', color: '#d11a1a' };

  it('prend les réglages à question et leur tenue, laisse ici le reste', () => {
    const theirs = {
      'tracker.sportSettings': {
        thresholds: { wingfoil: 12 }, activitiesVersion: 11, recordActivity: 'a-trail', timerPresets: [2], gearGroups: { running: [] }, futur: 1, textScales: 2,
      },
      'tracker.runnerProfile': { me: { weightKg: 80 } },
    };
    const mine = {
      'tracker.sportSettings': { thresholds: { wingfoil: 9 }, longPressMs: 1500, activitiesVersion: 10, recordActivity: 'wingfoil', timerPresets: [1], textScales: 3 },
      'tracker.runnerProfile': { me: { weightKg: 70 } },
    };
    expect(askedValues(theirs, mine)).toEqual({
      'tracker.sportSettings': { thresholds: { wingfoil: 12 }, activitiesVersion: 11, recordActivity: 'wingfoil', timerPresets: [1], textScales: 3, futur: 1 },
    });
    expect(askedValues({ 'tracker.runnerProfile': { me: {} } }, mine)).toEqual({});
  });

  it('activité que l’autre n’a plus : elle part, avec son matériel et sa case « Zones »', () => {
    const mine = {
      'tracker.sportSettings': { activities: [...DEFAULT_ACTIVITIES, extra], gearGroups: { running: [], 'a-essai': [] }, hrZoneLines: { 'a-essai': true } },
    };
    expect(askedValues({ 'tracker.sportSettings': { activities: DEFAULT_ACTIVITIES } }, mine)).toEqual({
      'tracker.sportSettings': { activities: DEFAULT_ACTIVITIES, gearGroups: { running: [] }, hrZoneLines: {} },
    });
  });
});

describe('adoptedValues', () => {
  it("prend les réglages de l'autre appareil, mais garde les choix retenus de celui-ci", () => {
    const theirs = {
      'tracker.sportSettings': {
        thresholds: { wingfoil: 12 }, recordActivity: 'a-trail', moduleActivity: { voile: 'a-kite' }, intervalPresets: [1], timerPresets: [2],
        lastTimerWorkout: { reps: 9, workS: 20, restS: 10 },
      },
      'tracker.runnerProfile': { me: { weightKg: 80 } },
    };
    const mine = {
      'tracker.sportSettings': {
        thresholds: { wingfoil: 9 }, recordActivity: 'wingfoil', lastIntervalWorkout: { reps: 4, workS: 60, restS: 60 },
        lastTimerWorkout: { reps: 8, workS: 40, restS: 20 },
      },
    };
    expect(adoptedValues(theirs, mine)).toEqual({
      'tracker.sportSettings': {
        thresholds: { wingfoil: 12 }, intervalPresets: [1], timerPresets: [2], recordActivity: 'wingfoil',
        lastIntervalWorkout: { reps: 4, workS: 60, restS: 60 }, lastTimerWorkout: { reps: 8, workS: 40, restS: 20 },
      },
      'tracker.runnerProfile': { me: { ...EMPTY_RUNNER_PROFILE, weightKg: 80 } },
    });
  });

  it('rend tel quel un fichier sans réglage de support ni profil', () => {
    const theirs = { 'tracker.autre': 1 };
    expect(adoptedValues(theirs, { 'tracker.sportSettings': { recordActivity: 'x' } })).toBe(theirs);
  });

  it('relit le profil du pratiquant champ par champ (lot 143)', () => {
    const theirs = { 'tracker.runnerProfile': { me: { weightKg: 9000, hrMax: 190, inconnu: 1 } } };
    expect(adoptedValues(theirs, {})).toEqual({ 'tracker.runnerProfile': { me: { ...EMPTY_RUNNER_PROFILE, hrMax: 190, hrMaxSource: { kind: 'saisie', atMs: null } } } });
  });

  it("ne reprend pas un profil qui n'a pas la forme attendue", () => {
    expect(checkedValues({ 'tracker.runnerProfile': 'abîmé', 'tracker.sportSettings': {} })).toEqual({ 'tracker.sportSettings': {} });
  });
});
