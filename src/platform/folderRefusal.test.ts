import { describe, expect, it } from 'vitest';
import { folderRefusalReason, folderRefusalText, parentFolder, type FolderRefusalReason } from './folderRefusal';

describe('folderRefusalText (lots 365 et 366)', () => {
  const folder = 'C:\\Program Files\\Tracker';
  const starts: Record<FolderRefusalReason, string> = {
    systeme: `Tracker ne peut rien enregistrer dans ${folder} : Windows réserve ce dossier aux programmes.`,
    lectureSeule: `Tracker ne peut rien enregistrer dans ${folder} : ce disque est en lecture seule.`,
    plein: `Tracker ne peut rien enregistrer dans ${folder} : ce disque est plein.`,
    acces: `Tracker ne peut rien enregistrer dans ${folder} : Windows en refuse l'accès.`,
    protege: `Tracker ne peut rien enregistrer dans ${folder} : Windows en refuse l'accès. Sa protection contre les rançongiciels en est peut-être la cause.`,
    nomPris: 'Un fichier porte déjà le nom Tracker dans C:\\Program Files.',
    introuvable: `Le dossier ${folder} n'existe plus, ou son disque est débranché.`,
    programme: `${folder} appartient au programme Tracker : vos sessions pourraient y être effacées par une mise à jour.`,
    copies: `${folder} est réservé aux copies de sécurité.`,
  };

  it('une phrase par raison, puis « Choisissez un autre dossier. » sans conseil ni dossier gardé', () => {
    for (const [reason, start] of Object.entries(starts)) {
      expect(folderRefusalText({ reason: reason as FolderRefusalReason, folder })).toBe(`${start} Choisissez un autre dossier.`);
    }
  });

  it('le dossier conseillé, ou celui resté en service', () => {
    expect(folderRefusalText({ reason: 'copies', folder, advised: 'D:\\Tracker' })).toBe(`${starts.copies} Dossier conseillé : D:\\Tracker.`);
    expect(folderRefusalText({ reason: 'copies', folder, kept: 'D:\\Tracker' })).toBe(`${starts.copies} Rien n'a changé : vos sessions restent dans D:\\Tracker.`);
    expect(folderRefusalText({ reason: 'plein', folder, kept: 'D:\\Copies', use: 'copies' })).toBe(`${starts.plein} Les copies restent dans D:\\Copies.`);
    expect(folderRefusalText({ reason: 'programme', folder, use: 'copies' })).toContain('vos copies pourraient');
  });

  it('la raison seule, et le dossier qui porte celui refusé (lot 367)', () => {
    expect(folderRefusalReason({ reason: 'plein', folder, advised: 'D:\\Tracker', kept: 'E:\\Tracker' })).toBe(starts.plein);
    expect(parentFolder(folder)).toBe('C:\\Program Files');
    expect(parentFolder('D:\\Tracker')).toBe('D:\\');
  });

  it('la racine d’un disque garde sa barre', () => {
    expect(folderRefusalText({ reason: 'nomPris', folder: 'D:\\Tracker' })).toMatch(/^Un fichier porte déjà le nom Tracker dans D:\\\. /);
  });

  it('au téléphone et dans le navigateur, le système est nommé et le dossier mis entre guillemets', () => {
    const phone = { folder: 'Documents/Tracker', system: 'Android' };
    expect(folderRefusalText({ ...phone, reason: 'acces' })).toMatch(/^Tracker ne peut rien enregistrer dans le dossier « Documents\/Tracker » : Android en refuse l'accès\. /);
    expect(folderRefusalText({ ...phone, reason: 'nomPris' })).toMatch(/^Un fichier porte déjà le nom Tracker dans « Documents »\. /);
    expect(folderRefusalText({ ...phone, reason: 'introuvable' })).toMatch(/^Le dossier « Documents\/Tracker » n'existe plus\. /);
  });
});
