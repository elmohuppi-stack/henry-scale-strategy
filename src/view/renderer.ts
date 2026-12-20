// Draws the ship, machines, grid, views (power, air) and previews on a canvas (Canvas 2D).
// World units: one square = 1 × 1. Each square is drawn as four triangles (see grid.ts).

import type { Order } from '../sim/orders';
import { cellCorners, cellKey, centroid, EDGE_INDICES, edgeKey, edgeWorld, LATTICE_DIRS, latticeToWorld, neighbor, parseCell, squareCenter, type Lattice, type Pt } from '../sim/grid';
import { MACHINES } from '../sim/machines';
import type { Room, Ship } from '../sim/ship';
import { makeBackground } from './background';
import { SpriteCache } from './spriteCache';

export interface Camera {
  /** World point at the center of the screen */
  x: number;
  y: number;
  /** Pixels per world unit (side length of one square) */
  scale: number;
}

export type ViewMode = 'normal' | 'energie' | 'luft' | 'wasser' | 'probleme';

/** A machine to be built or moved to: a hologram (M5.5, section 5). progress 0..1 is the crew's work. */
export interface Ghost { type: string; cells: string[]; facing: number; progress: number }

/** Sprites are drawn only when zoomed in this far (scale in pixels per square); further out, plain triangles. */
const SPRITE_MIN_SCALE = 12;

/** Centre and side of the square box that covers a machine's squares. */
interface Box { cx: number; cy: number; size: number }
function machineBox(cells: string[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of cells) {
    const [x, y] = squareCenter(k);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.max(1, x1 - x0 + 1, y1 - y0 + 1) };
}

/** Machines of the water and food cycle: ice → water → algae and food → crew → recycling */
const WATER_CYCLE = new Set(['schmelzer', 'aufbereiter', 'hydro', 'algentank']);

export interface Overlay {
  brushCells: string[];
  brushMode: 'add' | 'remove';
  edgePreview: string[];
  edgeMode: 'wall' | 'door' | 'remove';
  latticeMarker: Lattice | null;
  hoverRoom: Room | null;
  selectedRoom: Room | null;
  machinePreview: { cells: string[]; ok: boolean } | null;
  /** Machines with / without power (power view only) */
  mode: ViewMode;
  powered: Set<string>;
  unpowered: Set<string>;
  /** Air pressure per cell in percent (air view only) */
  air: (cell: string) => number;
  /** Problems per machine anchor (problems view) */
  issues: Map<string, { level: 'warn' | 'fail' }>;
  /** Hull edges with a breach */
  breaches: string[];
  /** Planned construction (M5.5): dashed outlines until the crew has done them */
  orders: Order[];
  /** Planned relocations (M5.5): from the machine's anchor to the target anchor */
  relocations: { from: string; to: string }[];
  /** Ice chunks in reach */
  chunks: { id: number; x: number; y: number; liters: number }[];
  /** Living crew: the triangle each one stands on and their state */
  crew: { id: number; cell: string; state: string }[];
  /** Corpses: the triangle where each one died */
  corpses: { cell: string }[];
  /** Crew member shown in the crew panel (ringed on the map) */
  highlightCrew: number | null;
  /** Chunk under the pointer while grabbing */
  highlightChunk: number | null;
  /** Holograms of machines to be built or moved to */
  ghosts: Ghost[];
  /** Sim clock in seconds: the animations run on it, so they stop when the game is paused */
  simTime: number;
}

/** Crew dot colours by state */
const CREW_COLORS: Record<string, string> = { awake: '#7fe3a1', asleep: '#7ab8ff', unconscious: '#ffb347' };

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
  readonly sprites = new SpriteCache();
  /** Called when a sprite has loaded: the map should be redrawn */
  onAsset: (() => void) | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.sprites.onReady = () => this.onAsset?.();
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
    const px = 1 / s; // one screen pixel width in world units

    const [x0, y0] = this.screenToWorld(cam, 0, 0);
    const [x1, y1] = this.screenToWorld(cam, this.w, this.h);
    if (s >= 9) this.drawGrid(x0, y0, x1, y1, px);

    // Floor, colored by room (normal) or by air pressure (air view)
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

    // Interior walls
    this.strokeEdges(ship.walls, '#1d2126', 0.2 + px);
    this.strokeEdges(ship.walls, '#737c85', 0.13);
    // Hull
    const hull = ship.hullEdges();
    this.strokeEdges(hull, '#14181d', 0.36 + px * 2);
    this.strokeEdges(hull, '#7d8690', 0.24);
    this.strokeEdges(hull, '#a8b1ba', 0.07);
    // Doors
    for (const d of ship.doors) this.door(d, '#e0b13a');

    // Cables and pipes in their views; cut cables are drawn as red crosses
    const liveCables = new Set([...ship.cables].filter((k) => !ship.brokenCables.has(k)));
    if (ov.mode === 'energie') this.drawNet(liveCables, '#ffd24d', px, 0.07);
    if (ov.mode === 'luft') this.drawNet(ship.pipes, '#7fe6ff', px, 0.06);
    this.drawBroken(ship, px);

    // Breaches in the hull
    if (ov.breaches.length) {
      this.strokeEdges(ov.breaches, '#ff3b3b', 0.2);
      this.dots(ov.breaches.map((e) => { const [a, b] = edgeWorld(e); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }), '#ff3b3b', 0.12);
    }

    // Planned construction: dashed outlines, cyan to build, red to take down
    this.drawOrders(ov.orders, px);
    this.drawRelocations(ov.relocations, px);
    this.drawGhosts(ov.ghosts, s, ov.simTime);

    // Machines
    const machines = ship.machineList();
    for (const m of machines) {
      let col = MACHINES[m.type].color;
      let alpha = 'b8';
      if (ov.mode === 'energie') {
        if (m.state === 'aus') { col = '#4a525b'; alpha = '80'; }
        else if (ov.unpowered.has(m.anchor)) col = '#ff5d5d';
        else if (ov.powered.has(m.anchor)) col = '#5fe08a';
        // Suppliers (reactor, battery) are never in the powered set: green while they work, red with an issue
        else if ((m.type === 'reaktor' || m.type === 'batterie') && !ov.issues.has(m.anchor)) col = '#5fe08a';
        else col = '#ff5d5d';
      } else if (ov.mode === 'wasser') {
        const iss = ov.issues.get(m.anchor);
        if (!WATER_CYCLE.has(m.type)) { col = '#4a525b'; alpha = '40'; }
        else if (m.state === 'aus') { col = '#4a525b'; alpha = '80'; }
        else if (!iss) { col = '#5fe08a'; }
        else col = iss.level === 'fail' ? '#ff5d5d' : '#ffb86b';
      } else if (ov.mode === 'probleme') {
        const iss = ov.issues.get(m.anchor);
        if (m.state === 'aus') { col = '#4a525b'; alpha = '80'; }
        else if (!iss) { col = '#5fe08a'; }
        else col = iss.level === 'fail' ? '#ff5d5d' : '#ffb86b';
      } else if (m.state === 'aus') {
        alpha = '55';
      }
      // The sprite is drawn first; the colour of the view washes over it (triangles, faint in the normal view)
      const box = machineBox(m.cells);
      const sprite = s >= SPRITE_MIN_SCALE ? this.sprites.get(m.type, false, box.size * s * this.dpr) : null;
      if (sprite) {
        ctx.save();
        ctx.globalAlpha = m.state === 'aus' ? 0.45 : 1;
        this.blit(sprite, box, m.facing);
        ctx.restore();
        if (ov.mode === 'normal') alpha = '14';
      }
      ctx.fillStyle = col + alpha;
      ctx.beginPath();
      for (const k of m.cells) this.tri(k, 0.92);
      ctx.fill();
      if (sprite && m.state === 'aktiv' && ov.powered.has(m.anchor)) this.animate(m.type, box, ov.simTime);
    }
    if (s >= 14) {
      // Facing: line from the square center in the direction the machine faces
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = px * 2.2;
      for (const m of machines) {
        const [x, y] = squareCenter(m.anchor);
        const [vx, vy] = latticeToWorld(LATTICE_DIRS[m.facing]);
        const h = Math.hypot(vx, vy);
        const ex = x + (vx / h) * 0.3, ey = y + (vy / h) * 0.3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ex, ey, Math.max(0.05, px * 3), 0, 7);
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
        const [x, y] = squareCenter(m.anchor);
        const label = MACHINES[m.type].short;
        ctx.strokeText(label, x, y - 0.22);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(label, x, y - 0.22);
      }
    }

    // Corpses (grey cross) and living crew (dot in the state colour)
    for (const k of ov.corpses) {
      const [x, y] = centroid(...parseCell(k.cell));
      ctx.beginPath();
      ctx.moveTo(x - 0.18, y - 0.18); ctx.lineTo(x + 0.18, y + 0.18);
      ctx.moveTo(x + 0.18, y - 0.18); ctx.lineTo(x - 0.18, y + 0.18);
      ctx.lineWidth = px * 3;
      ctx.strokeStyle = '#9aa3ad';
      ctx.stroke();
    }
    for (const c of ov.crew) {
      const [x, y] = centroid(...parseCell(c.cell));
      ctx.beginPath();
      // A small figure: standing and bobbing while awake, lying down otherwise
      const lying = c.state !== 'awake';
      const bob = lying ? 0 : 0.025 * Math.sin(ov.simTime * 10 + c.id);
      ctx.lineWidth = px * 2;
      ctx.strokeStyle = 'rgba(0,0,0,.7)';
      ctx.fillStyle = CREW_COLORS[c.state] ?? '#ffffff';
      if (lying) ctx.ellipse(x, y, 0.2, 0.11, 0, 0, 7);
      else ctx.ellipse(x, y + bob, 0.12, 0.16, 0, 0, 7);
      ctx.fill();
      ctx.stroke();
      if (!lying) {
        ctx.beginPath();
        ctx.arc(x, y + bob - 0.12, 0.07, 0, 7);
        ctx.fillStyle = '#f2ead8';
        ctx.fill();
        ctx.stroke();
      }
      if (c.id === ov.highlightCrew) {
        ctx.beginPath();
        ctx.arc(x, y, 0.27, 0, 7);
        ctx.lineWidth = px * 3;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
    }

    // Ice chunks drifting outside the hull
    for (const c of ov.chunks) {
      const hi = c.id === ov.highlightChunk;
      ctx.beginPath();
      this.lumpy(c.x, c.y, hi ? 0.42 : 0.3, c.id);
      ctx.fillStyle = hi ? 'rgba(200,240,255,.95)' : 'rgba(170,220,255,.8)';
      ctx.fill();
      ctx.lineWidth = px * 2;
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.stroke();
      if (s >= 14) {
        ctx.font = '600 0.22px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#e6f6ff';
        ctx.fillText(`${c.liters} L ice`, c.x, c.y + 0.36);
      }
    }

    // Selection / hover
    if (ov.hoverRoom && ov.hoverRoom !== ov.selectedRoom) this.outlineRoom(ov.hoverRoom, 'rgba(255,255,255,.35)', px * 1.5);
    if (ov.selectedRoom) this.outlineRoom(ov.selectedRoom, 'rgba(120,220,255,.95)', px * 2.5);

    // Machine preview
    if (ov.machinePreview) {
      ctx.fillStyle = ov.machinePreview.ok ? 'rgba(95,224,138,.45)' : 'rgba(255,93,93,.45)';
      ctx.beginPath();
      for (const k of ov.machinePreview.cells) this.tri(k, 0.92);
      ctx.fill();
    }
    // Brush preview
    if (ov.brushCells.length) {
      ctx.fillStyle = ov.brushMode === 'add' ? 'rgba(95,224,138,.35)' : 'rgba(255,93,93,.35)';
      ctx.beginPath();
      for (const k of ov.brushCells) this.tri(k, 0.94);
      ctx.fill();
    }
    // Edge preview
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
  }

  /** Red cross per cut cable. */
  private drawOrders(orders: Order[], px: number): void {
    if (!orders.length) return;
    const { ctx } = this;
    ctx.setLineDash([px * 4, px * 3]);
    ctx.lineWidth = Math.max(px * 1.5, 0.04);
    for (const mode of ['build', 'decon'] as const) {
      ctx.strokeStyle = mode === 'build' ? '#7fe0ff' : '#ff5d5d';
      ctx.beginPath();
      for (const o of orders) {
        if (o.mode !== mode) continue;
        if (o.what === 'wall' || o.what === 'door') {
          const [a, b] = edgeWorld(o.key);
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
        } else if (o.what === 'cable' || o.what === 'pipe') {
          const [x, y] = centroid(...parseCell(o.key));
          ctx.moveTo(x + 0.12, y);
          ctx.arc(x, y, 0.12, 0, 7);
        } else {
          this.tri(o.key, 0.9);
        }
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  /** A marker on each machine that is to be moved, and a dashed line to where it goes */
  private drawRelocations(list: { from: string; to: string }[], px: number): void {
    if (!list.length) return;
    const { ctx } = this;
    ctx.strokeStyle = '#c08bff';
    ctx.lineWidth = Math.max(px * 1.5, 0.05);
    ctx.setLineDash([px * 3, px * 3]);
    ctx.beginPath();
    for (const r of list) {
      const [x1, y1] = centroid(...parseCell(r.from));
      const [x2, y2] = centroid(...parseCell(r.to));
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#c08bff';
    ctx.beginPath();
    for (const r of list) {
      const [x, y] = centroid(...parseCell(r.from));
      ctx.moveTo(x + 0.22, y);
      ctx.arc(x, y, 0.22, 0, 7);
    }
    ctx.fill();
  }

  /** Draws a sprite centred on a machine's box, turned by its facing in 45° steps. */
  private blit(img: CanvasImageSource, box: Box, facing: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(box.cx, box.cy);
    ctx.rotate((facing * Math.PI) / 4);
    ctx.drawImage(img, -box.size / 2, -box.size / 2, box.size, box.size);
    ctx.restore();
  }

  /** Holograms: grey-cyan sprites at about 35% see-through with a slow shimmer; the crew's progress fills them up. */
  private drawGhosts(list: Ghost[], s: number, t: number): void {
    const { ctx } = this;
    for (const g of list) {
      const box = machineBox(g.cells);
      const sprite = s >= SPRITE_MIN_SCALE ? this.sprites.get(g.type, true, box.size * s * this.dpr) : null;
      const shimmer = 0.35 + 0.08 * Math.sin(t * 2 + box.cx);
      if (!sprite) {
        // Sprite still loading (or zoomed far out): a plain hologram of the footprint
        ctx.fillStyle = `rgba(150,220,255,${shimmer})`;
        ctx.beginPath();
        for (const k of g.cells) this.tri(k, 0.92);
        ctx.fill();
        continue;
      }
      ctx.save();
      ctx.globalAlpha = shimmer;
      this.blit(sprite, box, g.facing);
      ctx.restore();
      if (g.progress > 0) {
        // Progress: the more solid sprite rises from the bottom of the box
        const top = box.cy + box.size / 2 - g.progress * box.size;
        ctx.save();
        ctx.beginPath();
        ctx.rect(box.cx - box.size, top, box.size * 2, box.size * 2);
        ctx.clip();
        ctx.globalAlpha = 0.8;
        this.blit(sprite, box, g.facing);
        ctx.restore();
      }
    }
  }

  /** Moving parts of an active, powered machine (M5.5, section 1). They run on the sim clock. */
  private animate(type: string, box: Box, t: number): void {
    const { ctx } = this;
    const { cx, cy, size } = box;
    ctx.save();
    switch (type) {
      case 'reaktor':
        ctx.fillStyle = `rgba(127,220,255,${0.2 + 0.12 * Math.sin(t * 3)})`;
        ctx.beginPath();
        ctx.arc(cx, cy, size * (0.45 + 0.04 * Math.sin(t * 3)), 0, 7);
        ctx.fill();
        break;
      case 'triebwerk': {
        const len = size * (0.22 + 0.07 * Math.sin(t * 25));
        ctx.fillStyle = 'rgba(255,179,71,.85)';
        ctx.beginPath();
        ctx.moveTo(cx - size * 0.08, cy + size * 0.3);
        ctx.lineTo(cx + size * 0.08, cy + size * 0.3);
        ctx.lineTo(cx, cy + size * 0.3 + len);
        ctx.fill();
        break;
      }
      case 'algentank':
        ctx.fillStyle = 'rgba(200,255,220,.7)';
        for (let k = 0; k < 3; k++) {
          const f = (t * 0.5 + k / 3) % 1;
          ctx.beginPath();
          ctx.arc(cx + (k - 1) * size * 0.2, cy + size * 0.25 - f * size * 0.55, size * 0.04, 0, 7);
          ctx.fill();
        }
        break;
      case 'sensor':
      case 'geschuetz': {
        const a = t * 1.5;
        ctx.strokeStyle = 'rgba(255,255,255,.8)';
        ctx.lineWidth = size * 0.04;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * size * 0.4, cy + Math.sin(a) * size * 0.4);
        ctx.stroke();
        break;
      }
      case 'schmelzer':
      case 'aufbereiter':
      case 'hydro': {
        const a = t * 2;
        ctx.strokeStyle = 'rgba(255,255,255,.7)';
        ctx.lineWidth = size * 0.03;
        ctx.beginPath();
        ctx.arc(cx, cy, size * 0.12, a, a + 1.2);
        ctx.stroke();
        break;
      }
    }
    // Status light of every active, powered machine
    ctx.fillStyle = `rgba(95,224,138,${0.55 + 0.45 * Math.sin(t * 6)})`;
    ctx.beginPath();
    ctx.arc(cx + size * 0.36, cy - size * 0.36, size * 0.05, 0, 7);
    ctx.fill();
    ctx.restore();
  }

  /** An ice chunk's outline: a lumpy shape, the same for the same chunk every frame. Adds to the current path. */
  private lumpy(x: number, y: number, r: number, id: number): void {
    const { ctx } = this;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const rr = r * (1 + 0.14 * Math.sin(k * 2.3 + id) + 0.08 * Math.cos(k * 3.7 + id * 1.3));
      if (k === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
  }

  private drawBroken(ship: Ship, px: number): void {
    if (!ship.brokenCables.size) return;
    const { ctx } = this;
    ctx.strokeStyle = '#ff3b3b';
    ctx.lineWidth = Math.max(px * 2.5, 0.07);
    ctx.beginPath();
    for (const k of ship.brokenCables) {
      const [x, y] = centroid(...parseCell(k));
      const r = 0.16;
      ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
      ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
    }
    ctx.stroke();
  }

  private dots(points: Pt[], color: string, r: number): void {
    const { ctx } = this;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [x, y] of points) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, 7);
    }
    ctx.fill();
  }

  /** Path of one triangle, shrunk toward its centroid by factor f. */
  private tri(key: string, f: number): void {
    const [i, j, d] = parseCell(key);
    const pts = cellCorners(i, j, d);
    const [cx, cy] = centroid(i, j, d);
    pts.forEach(([x, y], n) => {
      const X = cx + (x - cx) * f, Y = cy + (y - cy) * f;
      if (n === 0) this.ctx.moveTo(X, Y); else this.ctx.lineTo(X, Y);
    });
    this.ctx.closePath();
  }

  /** Cables or pipes: a dot per triangle, connected to neighbors that also belong to the set. */
  private drawNet(cells: Set<string>, color: string, px: number, dot: number): void {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(px * 2, dot * 0.5);
    ctx.beginPath();
    for (const k of cells) {
      const [i, j, d] = parseCell(k);
      const [x, y] = centroid(i, j, d);
      for (const e of EDGE_INDICES) {
        const nk = cellKey(...neighbor(i, j, d, e));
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
      const [i, j, d] = parseCell(k);
      for (const e of EDGE_INDICES) if (!inRoom.has(cellKey(...neighbor(i, j, d, e)))) edges.push(edgeKey(i, j, d, e));
    }
    this.strokeEdges(edges, color, width);
  }

  /** Square grid: sides (axis-aligned) and both diagonals of every square. */
  private drawGrid(x0: number, y0: number, x1: number, y1: number, px: number): void {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(130,160,190,.09)';
    ctx.lineWidth = px;
    ctx.beginPath();
    for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y1);
    }
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
    }
    // Diagonals y − x = n and x + y = n (integer n)
    for (let n = Math.floor(y0 - x1) - 1; n <= Math.ceil(y1 - x0) + 1; n++) {
      ctx.moveTo(x0, x0 + n);
      ctx.lineTo(x1, x1 + n);
    }
    for (let n = Math.floor(x0 + y0) - 1; n <= Math.ceil(x1 + y1) + 1; n++) {
      ctx.moveTo(x0, n - x0);
      ctx.lineTo(x1, n - x1);
    }
    ctx.stroke();
  }
}

/** Color for air pressure: red (empty) through yellow to green-blue (full). */
function airColor(a: number): string {
  const t = Math.max(0, Math.min(1, a / 100));
  const hue = 4 + t * 150;
  return `hsla(${hue.toFixed(0)}, 70%, 45%, 0.85)`;
}
