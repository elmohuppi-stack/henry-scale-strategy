// The floor, drawn once into an image in world coordinates (M5.6, phase 2). It is rebuilt only when the ship
// changes (ship.revision) or the zoom moves to another detail level. Each square varies slightly; panels get a
// bevel; now and then a bolt or a vent, chosen from the square's position so it is the same every time.

import { cellCorners, centroid, edgeWorld, parseCell, type Pt } from '../sim/grid';
import type { Ship } from '../sim/ship';

/** Room colours of the floor (a fixed palette, picked per room by a hash of its anchor). */
export const ROOM_TINTS = ['#2f3439', '#2b3338', '#33372f', '#2c3a33', '#36333d', '#2d3544', '#3a3232', '#2c3842', '#34392c', '#3a3f44', '#363b45', '#2a3140', '#38332e'];

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export interface FloorImage {
  canvas: HTMLCanvasElement;
  /** World position of the image's top-left corner */
  x0: number;
  y0: number;
  /** Image pixels per world unit */
  ppu: number;
}

/** Shifts a #rrggbb colour's brightness by `amount` (−255..255). */
function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, v + amount));
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

export function buildFloorImage(ship: Ship, ppu: number): FloorImage | null {
  if (!ship.floor.size) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of ship.floor) {
    for (const [x, y] of cellCorners(...parseCell(k))) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  x0 -= 0.5; y0 -= 0.5; x1 += 0.5; y1 += 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((x1 - x0) * ppu);
  canvas.height = Math.ceil((y1 - y0) * ppu);
  const g = canvas.getContext('2d')!;
  g.setTransform(ppu, 0, 0, ppu, -x0 * ppu, -y0 * ppu);
  g.lineJoin = 'round';

  const tint = new Map<string, string>();
  for (const room of ship.rooms()) {
    const base = ROOM_TINTS[hash(room.anchor) % ROOM_TINTS.length];
    for (const k of room.cells) tint.set(k, base);
  }
  for (const k of ship.floor) {
    const [i, j, d] = parseCell(k);
    const h = hash(k);
    const corners = cellCorners(i, j, d);
    const [cx, cy] = centroid(i, j, d);
    const jitter = ((h % 1000) / 1000 - 0.5) * 12;
    g.beginPath();
    corners.forEach(([x, y], n) => (n === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
    g.closePath();
    g.fillStyle = shade(tint.get(k) ?? '#2f3439', jitter);
    g.fill();
    // Bevel: the upper edge catches light, the lower one falls into shadow; a thin seam around every panel
    g.lineWidth = 0.02;
    g.strokeStyle = 'rgba(0,0,0,.14)';
    g.stroke();
    for (let n = 0; n < 3; n++) {
      const p = corners[n], q = corners[(n + 1) % 3];
      const my = (p[1] + q[1]) / 2;
      if (Math.abs(my - cy) < 1e-6) continue;
      g.beginPath();
      g.moveTo(p[0], p[1]);
      g.lineTo(q[0], q[1]);
      g.lineWidth = 0.035;
      g.strokeStyle = my < cy ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.28)';
      g.stroke();
    }
    if (h % 23 === 0) {
      g.beginPath();
      g.arc(cx, cy, 0.04, 0, 7);
      g.fillStyle = 'rgba(210,220,230,.2)';
      g.fill();
    } else if (h % 37 === 1) {
      g.strokeStyle = 'rgba(0,0,0,.3)';
      g.lineWidth = 0.03;
      g.beginPath();
      for (let s = -1; s <= 1; s++) {
        g.moveTo(cx - 0.12, cy + s * 0.06);
        g.lineTo(cx + 0.12, cy + s * 0.06);
      }
      g.stroke();
    }
  }
  // Wall and hull shadows fall on the floor
  shadeEdges(g, ship.outlines().walls, 0.3);
  shadeEdges(g, [...ship.outlines().hull], 0.4);
  return { canvas, x0, y0, ppu };
}

/** Soft dark band along a set of wall edges, drawn on the floor so the walls look raised. */
export function shadeEdges(g: CanvasRenderingContext2D, edges: Iterable<string>, width: number): void {
  g.strokeStyle = 'rgba(0,0,0,.3)';
  g.lineWidth = width;
  g.beginPath();
  for (const e of edges) {
    const [a, b] = edgeWorld(e) as [Pt, Pt];
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
  }
  g.stroke();
}
