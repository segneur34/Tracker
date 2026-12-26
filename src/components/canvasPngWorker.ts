/**
 * Worker des images (lot 272b) : reçoit les pixels d'un canevas et les rend en PNG, hors du fil de l'affichage. Créé
 * par `canvasPng.ts` ; il n'importe rien. Dans la page, `toBlob` et `convertToBlob` attendent un moment calme, jusqu'à
 * 4 s sur le téléphone ; dans un worker, jamais.
 */

export interface PngRequest {
  id: number;
  bitmap: ImageBitmap;
}

/** `png` : `null` si la conversion a échoué, à refaire dans la page. */
export interface PngResponse {
  id: number;
  png: Blob | null;
}

/** Le peu du contexte d'un worker qui sert ici, sans la bibliothèque WebWorker de TypeScript. */
interface PngWorkerScope {
  onmessage: ((event: MessageEvent<PngRequest>) => void) | null;
  postMessage(message: PngResponse): void;
}

const scope = globalThis as unknown as PngWorkerScope;

const toPng = async (bitmap: ImageBitmap): Promise<Blob | null> => {
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    // Pixel pour pixel, transparence comprise.
    ctx.imageSmoothingEnabled = false;
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(bitmap, 0, 0);
    return await canvas.convertToBlob({ type: 'image/png' });
  } catch {
    return null;
  } finally {
    bitmap.close();
  }
};

scope.onmessage = ({ data: { id, bitmap } }) => {
  void toPng(bitmap).then((png) => scope.postMessage({ id, png }));
};
