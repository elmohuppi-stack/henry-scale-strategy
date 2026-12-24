// Machine sprites (M5.5, section 1): each SVG is rasterised once per zoom bucket into a canvas.
// The ghost variant (section 5) is grey and tinted cyan, made from the pixels, so it works in every browser.
import { SPRITE_SVG } from './sprites/index';

/** Pixel sizes of a sprite's side; the smallest that fits the zoom is used. */
const BUCKETS = [48, 96, 192, 384];

export class SpriteCache {
  /** Called when a sprite has loaded, so the map can be redrawn */
  onReady: (() => void) | null = null;
  private images = new Map<string, HTMLImageElement>();
  private loaded = new Set<string>();
  private rasters = new Map<string, HTMLCanvasElement>();

  /** The sprite of a machine at `px` pixels per side, or null while it is still loading. */
  get(type: string, ghost: boolean, px: number, look: SpriteLook = 'ok'): HTMLCanvasElement | null {
    const svg = SPRITE_SVG[type];
    if (!svg) return null;
    const size = BUCKETS.find((b) => b >= px) ?? BUCKETS[BUCKETS.length - 1];
    const key = `${type}|${ghost ? 'ghost' : 'solid'}|${look}|${size}`;
    const hit = this.rasters.get(key);
    if (hit) return hit;
    this.load(type, svg);
    if (!this.loaded.has(type)) return null;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d')!;
    g.drawImage(this.images.get(type)!, 0, 0, size, size);
    if (ghost) toGhost(g, size);
    else if (look === 'broken') toBroken(g, size);
    else if (look === 'dead') toDead(g, size);
    this.rasters.set(key, c);
    return c;
  }

  private load(type: string, svg: string): void {
    if (this.images.has(type)) return;
    const img = new Image();
    img.onload = () => { this.loaded.add(type); this.onReady?.(); };
    img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    this.images.set(type, img);
  }
}

/** Sprite looks by machine state (SM6 phase 3): broken machines are dimmer and less saturated; dead culture turns green brown-grey. */
export type SpriteLook = 'ok' | 'broken' | 'dead';

/** 70 % brightness and 40 % saturation, pixel by pixel. */
function toBroken(g: CanvasRenderingContext2D, size: number): void {
  const data = g.getImageData(0, 0, size, size);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, (l + (d[i + c] - l) * 0.4) * 0.7);
  }
  g.putImageData(data, 0, 0);
}

/** Green parts turned to hue 30° at 30 % saturation, keeping each pixel's lightness. */
function toDead(g: CanvasRenderingContext2D, size: number): void {
  const data = g.getImageData(0, 0, size, size);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const r = d[i], gr = d[i + 1], b = d[i + 2];
    if (!(gr > r && gr > b)) continue;
    const L = (Math.max(r, gr, b) + Math.min(r, gr, b)) / 2 / 255;
    const S = 0.3;
    const C = (1 - Math.abs(2 * L - 1)) * S;
    const X = C * (1 - Math.abs(((30 / 60) % 2) - 1));
    const m = L - C / 2;
    d[i] = Math.round((C + m) * 255);
    d[i + 1] = Math.round((X + m) * 255);
    d[i + 2] = Math.round(m * 255);
  }
  g.putImageData(data, 0, 0);
}

/** Grey with a cyan tint, pixel by pixel. */
function toGhost(g: CanvasRenderingContext2D, size: number): void {
  const data = g.getImageData(0, 0, size, size);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    d[i] = Math.min(255, l * 0.8);
    d[i + 1] = Math.min(255, l * 0.95 + 20);
    d[i + 2] = Math.min(255, l + 40);
  }
  g.putImageData(data, 0, 0);
}
