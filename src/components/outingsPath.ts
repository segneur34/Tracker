import L from 'leaflet';
import type { WorldLine } from '../library/outingHit';

/**
 * Toutes les traces de la carte des sorties (lot 345) en une seule couche
 * Leaflet, sur un canevas (`L.canvas`), comme `ColoredTrackPath`. Un tracé par
 * sortie, transparent : là où l'on passe souvent, la couleur se renforce ; un
 * seul tracé pour toute une famille ne se cumulerait pas. Les points sont déjà
 * projetés (`worldLine`) ; une trace hors de la zone dessinée est sautée.
 *
 * Le moteur canevas de Leaflet garde la main : il appelle `_project` quand le
 * zoom change, `_update` quand la vue bouge, et `_updatePath` pendant qu'il
 * dessine, en fin de geste seulement. La couche ne capte pas le toucher : la
 * page cherche elle-même les traces dessous (`outingsUnder`).
 */

/** Ce que la couche lit du moteur canevas, hors des déclarations publiques de Leaflet. */
interface CanvasInternals {
  _ctx: CanvasRenderingContext2D;
  /** Vrai pendant que le moteur redessine ses couches : on ne dessine qu'alors. */
  _drawing: boolean;
  /** Zone dessinée du canevas, en pixels de la couche. */
  _bounds: L.Bounds;
}

/** Une trace et sa couleur, dans l'ordre du dessin : la dernière par-dessus. */
export interface OutingLine {
  line: WorldLine;
  color: string;
}

export class OutingsPath extends L.Path {
  private lines: readonly OutingLine[] = [];
  /** Emprise en pixels, lue par le moteur canevas pour ses redessins partiels. */
  _pxBounds: L.Bounds | undefined = undefined;

  constructor(renderer: L.Canvas) {
    super();
    L.Util.setOptions(this, { interactive: false, renderer });
  }

  /** Autres traces, autre épaisseur ou autre opacité : redessinées dans le même canevas, sans image vide entre les deux. */
  show(lines: readonly OutingLine[], weight: number, opacity: number): void {
    this.lines = lines;
    L.Util.setOptions(this, { weight, opacity });
    this.redraw();
  }

  _project(): void {
    const scale = 2 ** this._map.getZoom();
    const origin = this._map.getPixelOrigin();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const { line } of this.lines) {
      if (line.minX < minX) minX = line.minX;
      if (line.maxX > maxX) maxX = line.maxX;
      if (line.minY < minY) minY = line.minY;
      if (line.maxY > maxY) maxY = line.maxY;
    }
    const pad = (this.options.weight ?? 0) / 2 + 1;
    this._pxBounds = minX === Infinity ? undefined : L.bounds(
      [minX * scale - origin.x - pad, minY * scale - origin.y - pad],
      [maxX * scale - origin.x + pad, maxY * scale - origin.y + pad]
    );
  }

  _update(): void {
    if (this._map) this._updatePath();
  }

  _updatePath(): void {
    const { _ctx: ctx, _drawing: drawing, _bounds: bounds } = (this as unknown as { _renderer: CanvasInternals })._renderer;
    const { min, max } = bounds ?? {};
    if (!drawing || !min || !max) return;
    const { weight = 0, opacity = 1 } = this.options;
    const scale = 2 ** this._map.getZoom();
    const origin = this._map.getPixelOrigin();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);
    ctx.globalAlpha = opacity;
    ctx.lineWidth = weight;
    for (const { line, color } of this.lines) {
      if (line.maxX * scale - origin.x < min.x - weight || line.minX * scale - origin.x > max.x + weight
        || line.maxY * scale - origin.y < min.y - weight || line.minY * scale - origin.y > max.y + weight) continue;
      const { world } = line;
      let penX = Math.round(world[0] * scale - origin.x);
      let penY = Math.round(world[1] * scale - origin.y);
      ctx.beginPath();
      ctx.moveTo(penX, penY);
      for (let i = 2; i + 1 < world.length; i += 2) {
        const x = Math.round(world[i] * scale - origin.x);
        const y = Math.round(world[i + 1] * scale - origin.y);
        // Points du même pixel : un seul, sauf le dernier (une trace réduite à un pixel garde son point).
        if (x === penX && y === penY && i + 3 < world.length) continue;
        ctx.lineTo(x, y);
        penX = x;
        penY = y;
      }
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** Ni clic ni survol. */
  _containsPoint(): boolean {
    return false;
  }

  _empty(): boolean {
    return this.lines.length === 0;
  }
}
