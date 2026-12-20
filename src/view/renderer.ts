// Zeichnet Schiff, Maschinen, Raster, Ansichten (Energie, Luft) und Vorschauen auf ein Canvas (Canvas 2D).

import { cellCorners, cellKey, centroid, EDGE_INDICES, edgeKey, edgeWorld, LATTICE_DIRS, latticeToWorld, neighbor, parseCell, type Lattice, type Pt, TH } from '../sim/grid';
import { MACHINES } from '../sim/machines';
import type { Room, Ship } from '../sim/ship';
import { makeBackground } from './background';

export interface Camera {
  /** Weltpunkt in der Bildschirmmitte */
  x: number;
  y: number;
  /** Pixel pro Welteinheit (Kantenlänge eines Dreiecks) */
  scale: number;
}

export type ViewMode = 'normal' | 'energie' | 'luft';

export interface Overlay {
  brushCells: string[];
  brushMode: 'add' | 'remove';
  edgePreview: string[];
  edgeMode: 'wall' | 'door' | 'remove';
  latticeMarker: Lattice | null;
  hoverRoom: Room | null;
  selectedRoom: Room | null;
  machinePreview: { cells: string[]; ok: boolean } | null;
  area: [Pt, Pt] | null;
  areaRemove: boolean;
  /** Ansicht: normal, Energie oder Luft */
  mode: ViewMode;
  /** Maschinen mit Strom bzw. ohne Strom (nur in der Energie-Ansicht) */
  powered: Set<string>;
  unpowered: Set<string>;
  /** Luftdruck je Feld in Prozent (nur in der Luft-Ansicht) */
  air: (cell: string) => number;
}

const ROOM_TINTS = ['#2f3439', '#2b3338', '#33372f', '#2c3a33', '#36333d', '#2d3544', '#3a3232', '#2c3842', '#34392c', '#3a3f44', '#363b45', '#2a3140', '#38332e'];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  dpr = 1;
  private bg: HTMLCanvasElement | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(): void {
    this.dpr = window.devicePixelRatio || 1;
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.bg = makeBackground(this.w, this.h, this.dpr);
  }

  screenToWorld(cam: Camera, sx: number, sy: number): Pt {
    return [(sx - this.w / 2) / cam.scale + cam.x, (sy - this.h / 2) / cam.scale + cam.y];
  }

  draw(ship: Ship, cam: Camera, ov: Overlay): void {
    const { ctx, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.bg) ctx.drawImage(this.bg, 0, 0, this.w, this.h);

    const s = cam.scale;
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (this.w / 2 - cam.x * s), dpr * (this.h / 2 - cam.y * s));
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const px = 1 / s; // eine Bildschirm-Pixelbreite in Welteinheiten

    const [x0, y0] = this.screenToWorld(cam, 0, 0);
    const [x1, y1] = this.screenToWorld(cam, this.w, this.h);
    if (s >= 9) this.drawGrid(x0, y0, x1, y1, px);

    // Boden, eingefärbt nach Raum (Normal) oder nach Luftdruck (Luft-Ansicht)
    if (ov.mode === 'luft') {
      for (const k of ship.floor) {
        const a = ov.air(k);
        ctx.fillStyle = airColor(a);
        ctx.beginPath();
        this.tri(k, 1);
        ctx.fill();
      }
    } else {
      for (const room of ship.rooms()) {
        const tint = ROOM_TINTS[hash(room.anchor) % ROOM_TINTS.length];
        ctx.fillStyle = tint;
        ctx.strokeStyle = tint;
        ctx.lineWidth = px * 1.2;
        ctx.beginPath();
        for (const k of room.cells) this.tri(k, 1);
        ctx.fill();
        ctx.stroke();
      }
    }
    if (s >= 14) {
      ctx.strokeStyle = 'rgba(255,255,255,.055)';
      ctx.lineWidth = px * 0.8;
      ctx.beginPath();
      for (const k of ship.floor) this.tri(k, 0.8);
      ctx.stroke();
    }

    // Innenwände
    this.strokeEdges(ship.walls, '#1d2126', 0.2 + px);
    this.strokeEdges(ship.walls, '#737c85', 0.13);
    // Hülle
    const hull = ship.hullEdges();
    this.strokeEdges(hull, '#14181d', 0.36 + px * 2);
    this.strokeEdges(hull, '#7d8690', 0.24);
    this.strokeEdges(hull, '#a8b1ba', 0.07);
    // Türen
    for (const d of ship.doors) this.door(d, '#e0b13a');

    // Leitungen und Rohre in ihren Ansichten
    if (ov.mode === 'energie') this.drawNet(ship.cables, '#ffd24d', px, 0.07);
    if (ov.mode === 'luft') this.drawNet(ship.pipes, '#7fe6ff', px, 0.06);

    // Maschinen
    const machines = ship.machineList();
    for (const m of machines) {
      let col = MACHINES[m.type].color;
      let alpha = 'b8';
      if (ov.mode === 'energie') {
        if (m.state === 'aus') { col = '#4a525b'; alpha = '80'; }
        else if (ov.unpowered.has(m.anchor)) col = '#ff5d5d';
        else if (ov.powered.has(m.anchor)) col = '#5fe08a';
        else col = '#ff5d5d';
      } else if (m.state === 'aus') {
        alpha = '55';
      }
      ctx.fillStyle = col + alpha;
      ctx.beginPath();
      for (const k of m.cells) this.tri(k, 0.92);
      ctx.fill();
    }
    if (s >= 14) {
      // Blickrichtung: Strich vom Schwerpunkt in die Richtung der Maschine
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = px * 2.2;
      for (const m of machines) {
        const [x, y] = centroid(...parseCell(m.anchor));
        const [dm, dj] = LATTICE_DIRS[m.facing];
        const [dx, dy] = latticeToWorld([dm, dj] as Lattice);
        const len = 0.42;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx * len, y + dy * len);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + dx * len, y + dy * len, Math.max(0.05, px * 3), 0, 7);
        ctx.fill();
      }
    }
    if (s >= 24) {
      ctx.font = '600 0.3px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = px * 3;
      ctx.strokeStyle = 'rgba(0,0,0,.75)';
      for (const m of machines) {
        const [x, y] = centroid(...parseCell(m.anchor));
        const label = MACHINES[m.type].short;
        ctx.strokeText(label, x, y - 0.22);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(label, x, y - 0.22);
      }
    }

    // Auswahl / Hover
    if (ov.hoverRoom && ov.hoverRoom !== ov.selectedRoom) this.outlineRoom(ov.hoverRoom, 'rgba(255,255,255,.35)', px * 1.5);
    if (ov.selectedRoom) this.outlineRoom(ov.selectedRoom, 'rgba(120,220,255,.95)', px * 2.5);

    // Maschinen-Vorschau
    if (ov.machinePreview) {
      ctx.fillStyle = ov.machinePreview.ok ? 'rgba(95,224,138,.45)' : 'rgba(255,93,93,.45)';
      ctx.beginPath();
      for (const k of ov.machinePreview.cells) this.tri(k, 0.92);
      ctx.fill();
    }
    // Pinsel-Vorschau
    if (ov.brushCells.length) {
      ctx.fillStyle = ov.brushMode === 'add' ? 'rgba(95,224,138,.35)' : 'rgba(255,93,93,.35)';
      ctx.beginPath();
      for (const k of ov.brushCells) this.tri(k, 0.94);
      ctx.fill();
    }
    // Kanten-Vorschau
    if (ov.edgePreview.length) {
      const col = ov.edgeMode === 'wall' ? 'rgba(160,220,255,.9)' : ov.edgeMode === 'door' ? 'rgba(255,211,77,.95)' : 'rgba(255,93,93,.9)';
      this.strokeEdges(ov.edgePreview, col, 0.18);
    }
    if (ov.latticeMarker) {
      const [mx, my] = latticeToWorld(ov.latticeMarker);
      ctx.beginPath();
      ctx.arc(mx, my, Math.max(0.09, px * 3), 0, 7);
      ctx.fillStyle = 'rgba(160,220,255,.95)';
      ctx.fill();
    }
    // Rechteck beim Füllen
    if (ov.area) {
      const [a, b] = ov.area;
      ctx.setLineDash([px * 6, px * 4]);
      ctx.strokeStyle = ov.areaRemove ? 'rgba(255,93,93,.9)' : 'rgba(95,224,138,.9)';
      ctx.lineWidth = px * 1.5;
      ctx.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
      ctx.setLineDash([]);
    }
  }

  private tri(key: string, f: number): void {
    const [c, r] = parseCell(key);
    const pts = cellCorners(c, r);
    const [cx, cy] = centroid(c, r);
    pts.forEach(([x, y], i) => {
      const X = cx + (x - cx) * f, Y = cy + (y - cy) * f;
      if (i === 0) this.ctx.moveTo(X, Y); else this.ctx.lineTo(X, Y);
    });
    this.ctx.closePath();
  }

  /** Leitungen oder Rohre: Punkt je Feld, Verbindung zu Nachbarn, die auch dazugehören. */
  private drawNet(cells: Set<string>, color: string, px: number, dot: number): void {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(px * 2, dot * 0.5);
    ctx.beginPath();
    for (const k of cells) {
      const [c, r] = parseCell(k);
      const [x, y] = centroid(c, r);
      for (const e of EDGE_INDICES) {
        const nk = cellKey(...neighbor(c, r, e));
        if (!cells.has(nk) || nk < k) continue;
        const [nx, ny] = centroid(...parseCell(nk));
        ctx.moveTo(x, y);
        ctx.lineTo(nx, ny);
      }
    }
    ctx.stroke();
    ctx.beginPath();
    for (const k of cells) {
      const [x, y] = centroid(...parseCell(k));
      ctx.moveTo(x + dot, y);
      ctx.arc(x, y, dot, 0, 7);
    }
    ctx.fill();
  }

  private strokeEdges(edges: Iterable<string>, color: string, width: number): void {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const e of edges) {
      const [a, b] = edgeWorld(e);
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
    }
    ctx.stroke();
  }

  private door(edge: string, color: string): void {
    const { ctx } = this;
    const [a, b] = edgeWorld(edge);
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1];
    const seg = (f: number, col: string, w: number) => {
      ctx.beginPath();
      ctx.moveTo(mx - dx * f, my - dy * f);
      ctx.lineTo(mx + dx * f, my + dy * f);
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.stroke();
    };
    seg(0.5, '#1d2126', 0.26);
    seg(0.38, color, 0.15);
    seg(0.04, '#1d2126', 0.17);
  }

  private outlineRoom(room: Room, color: string, width: number): void {
    const inRoom = new Set(room.cells);
    const edges: string[] = [];
    for (const k of room.cells) {
      const [c, r] = parseCell(k);
      for (const e of EDGE_INDICES) if (!inRoom.has(cellKey(...neighbor(c, r, e)))) edges.push(edgeKey(c, r, e));
    }
    this.strokeEdges(edges, color, width);
  }

  private drawGrid(x0: number, y0: number, x1: number, y1: number, px: number): void {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(130,160,190,.09)';
    ctx.lineWidth = px;
    ctx.beginPath();
    for (let j = Math.floor(y0 / TH); j <= Math.ceil(y1 / TH); j++) {
      ctx.moveTo(x0, j * TH);
      ctx.lineTo(x1, j * TH);
    }
    const k = 1 / Math.sqrt(3);
    // Schräge Linien x = n/2 ± y/√3 (n ungerade)
    const ym = Math.max(Math.abs(y0), Math.abs(y1));
    const nMin = Math.floor(2 * (x0 - ym * k)) - 2, nMax = Math.ceil(2 * (x1 + ym * k)) + 2;
    for (let n = nMin; n <= nMax; n++) {
      if ((n & 1) === 0) continue;
      ctx.moveTo(n / 2 + y0 * k, y0);
      ctx.lineTo(n / 2 + y1 * k, y1);
      ctx.moveTo(n / 2 - y0 * k, y0);
      ctx.lineTo(n / 2 - y1 * k, y1);
    }
    ctx.stroke();
  }
}

/** Farbe für Luftdruck: rot (leer) über gelb nach grün-blau (voll). */
function airColor(a: number): string {
  const t = Math.max(0, Math.min(1, a / 100));
  const hue = 4 + t * 150;
  return `hsla(${hue.toFixed(0)}, 70%, 45%, 0.85)`;
}
