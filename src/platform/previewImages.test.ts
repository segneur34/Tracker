import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { previewImageFiles } from './previewImages';

/** Greffon Filesystem factice du téléphone : chemins du dossier privé demandés, par opération. */
const phone = vi.hoisted(() => ({
  bridgeReads: [] as string[],
  deleted: [] as string[],
  listed: [] as { name: string; type: string }[],
  /** Images que le pont sait lire, en base64. */
  bridge: new Map<string, string>(),
}));

vi.mock('./runtime', () => ({ isNativeApp: () => true }));
vi.mock('./storage', () => ({ writesSuspended: () => false }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { convertFileSrc: (uri: string) => uri.replace('file://', 'https://localhost/_capacitor_file_') },
}));
vi.mock('./files', () => ({
  filesystem: async () => ({
    Directory: { Data: 'DATA' },
    Encoding: { UTF8: 'utf8' },
    Filesystem: {
      getUri: async ({ path, directory }: { path: string; directory: string }) => ({ uri: `file:///prive/${directory}/${path}` }),
      readFile: async ({ path }: { path: string }) => {
        phone.bridgeReads.push(path);
        const data = phone.bridge.get(path);
        if (data === undefined) throw new Error('absent');
        return { data };
      },
      readdir: async () => ({ files: phone.listed }),
      deleteFile: async ({ path, directory }: { path: string; directory: string }) => {
        phone.deleted.push(`${directory}/${path}`);
      },
    },
  }),
}));

const fetched = vi.fn<(url: string) => Promise<Response>>();

beforeEach(() => {
  phone.bridgeReads.length = 0;
  phone.deleted.length = 0;
  phone.bridge.clear();
  fetched.mockReset();
  vi.stubGlobal('fetch', fetched);
});

afterEach(() => vi.unstubAllGlobals());

describe('images de vignettes sur le téléphone', () => {
  it('lues par l’adresse de leur fichier, sans le pont', async () => {
    fetched.mockResolvedValue(new Response(new Uint8Array([1, 2, 3])));
    expect((await previewImageFiles.read('abc'))?.size).toBe(3);
    expect(fetched.mock.calls[0][0]).toBe('https://localhost/_capacitor_file_/prive/DATA/vignettes-images/abc.png');
    expect(phone.bridgeReads).toEqual([]);
  });

  it('adresse refusée : par le pont ; image absente : `null`', async () => {
    fetched.mockRejectedValueOnce(new Error('refusée')).mockResolvedValue(new Response(null, { status: 404 }));
    phone.bridge.set('vignettes-images/abc.png', btoa('abcd'));
    expect((await previewImageFiles.read('abc'))?.size).toBe(4);
    expect(await previewImageFiles.read('perdue')).toBeNull();
  });

  it('le ménage ne voit et n’efface que des images de leur dossier', async () => {
    phone.listed = [{ name: 'abc.png', type: 'file' }, { name: 'index.json', type: 'file' }, { name: 'sous.png', type: 'directory' }];
    expect(await previewImageFiles.names()).toEqual(['abc']);
    await previewImageFiles.remove(['abc']);
    expect(phone.deleted).toEqual(['DATA/vignettes-images/abc.png']);
  });
});
