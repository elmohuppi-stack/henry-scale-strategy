// Draws the ship on a canvas (Canvas 2D), in the order of milestone 5.6 (docs/milestone 5.6 visual overhaul.md):
// background, hull shadow, floor image, view colours, cables and pipes, grid (only when on), machine shadows,
// machines, walls and hull, crew and corpses, glows, then holograms, selection and previews.
// World units: one square = 1 × 1. Each square is drawn as four triangles (see grid.ts).

import type { Order } from '../sim/orders';
import { cellCorners, cellKey, centroid, EDGE_INDICES, edgeKey, edgeWorld, LATTICE_DIRS, latticeToWorld, neighbor, parseCell, squareCenter, type Lattice, type Pt } from '../sim/grid';
import { MACHINES, machineCells } from '../sim/machines';
import { CO2_SAFE_MAX, CO2_SUFFOCATE, DAY_SECONDS, O2_SAFE_MAX, O2_TARGET_MIN, TANK_CAPACITY } from '../sim/constants';
import { SCORCH_FADE_DAYS } from '../sim/fire';
import { tr } from '../ui/i18n';
import type { Room, Ship } from '../sim/ship';
import { makeBackground } from './background';
import { buildFloorImage, type FloorImage } from './floorImage';
import { chainEdges } from './outlines';
import { SpriteCache, type SpriteLook } from './spriteCache';

export interface Camera {
  /** World point at the center of the screen */
  x: number;
  y: number;
  /** Pixels per world unit (side length of one square) */
  scale: number;
}

export type ViewMode = 'normal' | 'energie' | 'luft' | 'co2' | 'wasser' | 'probleme';

/** Machines of the water and food cycle: ice → water → algae and food → crew → recycling */
const WATER_CYCLE = new Set(['schmelzer', 'aufbereiter', 'hydro', 'algentank']);

/** A machine to be built or moved to: a hologram (M5.5, section 5). progress 0..1 is the crew's work. */
export interface Ghost { type: string; cells: string[]; facing: number; progress: number }

/** A crew member as drawn: a position between two steps (see glide.ts), the way they face, and what they carry. */
export interface CrewView { id: number; x: number; y: number; dx: number; dy: number; moving: boolean; state: string; carry: string | null; /** Hurt: drawn with a red cross (SM6 phase 4) */ injured: boolean; /** Wearing a working suit: drawn with a ring (SM6 phase 6) */ suited: boolean; /** Decompressing: a pulsing vacuum ring (SM6 phase 5) */ decompressing: boolean; /** A rescue job for this crew member waits for someone: alert badge (SM6 phase 5) */ rescueWait: boolean; /** Suit air below SUIT_RETURN_AT: the ring blinks (SM6 phase 6) */ suitLow: boolean; /** Colour of the item in the torso vest slot (else the skin, else the state colour; equipment E4) */ bodyColor?: string; /** Colour of a shell item on the torso: a thin outline (E4) */ shellColor?: string; /** Some section is not sealed: the vacuum ring is drawn in danger colour (E4) */ openSeal?: boolean }

/** Sprites are drawn only when zoomed in this far (scale in pixels per square); further out, plain triangles. */
const SPRITE_MIN_SCALE = 12;

/** Centre and side of the square box that covers a machine's squares. */
interface Box { cx: number; cy: number; size: number }
/** A deterministic pseudo-random number in [0, 1) for a text key. */
function hash01(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

/** A pseudo-random number in [0, 1) for a text key (flame phases). */
function fireHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

function machineBox(cells: string[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of cells) {
    const [x, y] = squareCenter(k);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.max(1, x1 - x0 + 1, y1 - y0 + 1) };
}

/** Edges of a set of triangles that have no neighbour in the set: the outline of a footprint. */
function boundaryEdges(cells: string[]): string[] {
  const count = new Map<string, number>();
  for (const k of cells) {
    const [i, j, d] = parseCell(k);
    for (const e of EDGE_INDICES) {
      const key = edgeKey(i, j, d, e);
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  }
  return [...count].filter(([, n]) => n === 1).map(([key]) => key);
}

export interface Overlay {
  brushCells: string[];
  brushMode: 'add' | 'remove';
  edgePreview: string[];
  edgeMode: 'wall' | 'door' | 'remove';
  latticeMarker: Lattice | null;
  /** Leak points to mark with a red dot (lattice coordinates): shown in the air and problem views and while a wall tool is in use */
  leakDots: readonly (readonly [number, number])[];
  hoverRoom: Room | null;
  selectedRoom: Room | null;
  /** Anchor of the selected machine (SM6 phase 12): highlighted on the map */
  selectedMachine: string | null;
  machinePreview: { cells: string[]; ok: boolean } | null;
  /** Machines with / without power (power view only) */
  mode: ViewMode;
  powered: Set<string>;
  unpowered: Set<string>;
  /** O2 level per cell in kPa (air view) */
  air: (cell: string) => number;
  /** CO2 level per cell in kPa (CO2 view) */
  co2: (cell: string) => number;
  /** Problems per machine anchor (problems view) */
  issues: Map<string, { level: 'warn' | 'fail' }>;
  /** Hull edges with a breach */
  breaches: string[];
  /** Reactors under an event (unstable): their anchor and output factor (SM6 phase 9) */
  unstable: { anchor: string; factor: number }[];
  /** Breach particles: the edge middle, the outward angle and the age in sim s (SM6 phase 9) */
  bursts: { x: number; y: number; ang: number; age: number }[];
  /** Airlock doors (SM6 phase 7): drawn amber */
  airlockDoors: string[];
  /** Machines below MAINTAIN_AT (SM6 phase 3): a rust mark */
  worn: string[];
  /** Looks of machines by state: broken, or dead culture (SM6 phase 3) */
  looks: Record<string, SpriteLook>;
  /** Machines with a maintenance job (SM6 phase 3) */
  maintaining: string[];
  /** Fire (SM6 phase 10): intensity per burning triangle, the time of each scorch mark, the doors of sealed rooms, and open vents */
  fire: Record<string, number>;
  scorch: Record<string, number>;
  sealedDoors: string[];
  /** Door edges that are closed (the rest are open) */
  closedDoors: string[];
  ventOpen: string[];
  /** Planned construction (M5.5): dashed outlines until the crew has done them */
  orders: Order[];
  /** Planned relocations (M5.5): from the machine's anchor to the target anchor */
  relocations: { from: string; to: string }[];
  /** Holograms of machines to be built or moved to */
  ghosts: Ghost[];
  /** Sim clock in seconds: the animations run on it, so they stop when the game is paused */
  simTime: number;
  /** Ice chunks in reach */
  chunks: { id: number; x: number; y: number; liters: number }[];
  /** Living crew, drawn between steps */
  crew: CrewView[];
  /** Corpses: the triangle where each one died */
  corpses: { cell: string }[];
  /** Warning icons per room, keyed by the room's anchor cell: breach, noPower, badAir (SM6 phase 1) */
  roomFlags?: Map<string, Set<string>>;
  /** Open-to-space edges (outer, unplated); rooms in vacuum and rooms exposed, by anchor (SM6 phase 2) */
  openEdges: string[];
  vacuumRooms: string[];
  exposedRooms: string[];
  /** Crew member shown in the crew panel (ringed on the map) */
  highlightCrew: number | null;
  /** Chunk under the pointer while grabbing */
  highlightChunk: number | null;
  /** Grid lines on the floor (the grid toggle, G) */
  grid: boolean;
  /** Squares of rooms without power: darkened in the normal view */
  dim: Set<string>;
  /** Gas stored per tank (by anchor): the fill gauges */
  tanks: Record<string, number>;
  /** Vents that are moving gas right now (by anchor) */
  ventOn: Record<string, boolean>;
}

/** Crew dot colours by state */
const CREW_COLORS: Record<string, string> = { awake: '#7fe3a1', asleep: '#7ab8ff', unconscious: '#ffb347' };

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  dpr = 1;
  private bg: HTMLCanvasElement | null = null;
  readonly sprites = new SpriteCache();
  /** Called when a sprite has loaded: the map should be redrawn */
  onAsset: (() => void) | null = null;
  private floor: FloorImage | null = null;
  private floorKey = '';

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

  /** Inverse of screenToWorld: canvas pixels of a world point. */
  worldToScreen(cam: Camera, p: Pt): [number, number] {
    return [(p[0] - cam.x) * cam.scale + this.w / 2, (p[1] - cam.y) * cam.scale + this.h / 2];
  }

  /** The floor image for this ship, rebuilt when the ship changes or the zoom needs another detail level. */
  private ensureFloor(ship: Ship, scale: number): FloorImage | null {
    const ppu = scale * this.dpr <= 36 ? 32 : 64;
    const key = `${ship.revision}|${ppu}`;
    if (key !== this.floorKey) {
      this.floor = buildFloorImage(ship, ppu);
      this.floorKey = key;
    }
    return this.floor;
  }

  draw(ship: Ship, cam: Camera, ovReal: Overlay): void {
    const { ctx, dpr } = this;
    // Reduced motion (SM6 phase 12): every time-based animation stands still (time frozen at 0); the scorch fade uses the real time
    const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ov: Overlay = reduceMotion ? { ...ovReal, simTime: 0 } : ovReal;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.bg) ctx.drawImage(this.bg, 0, 0, this.w, this.h);

    const s = cam.scale;
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (this.w / 2 - cam.x * s), dpr * (this.h / 2 - cam.y * s));
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const px = 1 / s; // one screen pixel width in world units

    // 2. Hull shadow outside the hull
    const hullEdges = [...ship.outlines().hull];
    const hullChains = chainEdges(hullEdges);
    this.strokeChains(hullChains, '#05070a', 0.9, 0.5);

    // 3. Floor image
    const floor = this.ensureFloor(ship, s);
    if (floor) ctx.drawImage(floor.canvas, floor.x0, floor.y0, floor.canvas.width / floor.ppu, floor.canvas.height / floor.ppu);
    // Unpowered rooms are darker
    if (ov.mode === 'normal' && ov.dim.size) {
      ctx.fillStyle = 'rgba(0,0,0,.32)';
      ctx.beginPath();
      for (const k of ov.dim) this.tri(k, 1);
      ctx.fill();
    }

    // 4. View colour: air pressure over the floor
    if (ov.mode === 'luft' || ov.mode === 'co2') {
      ctx.globalAlpha = 0.55;
      for (const k of ship.floor) {
        ctx.fillStyle = ov.mode === 'luft' ? o2Color(ov.air(k)) : co2Color(ov.co2(k));
        ctx.beginPath();
        this.tri(k, 1);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // 5. Cables and pipes in their views; cut cables are drawn as red crosses
    const liveCables = new Set([...ship.cables].filter((k) => !ship.brokenCables.has(k)));
    if (ov.mode === 'energie') this.drawNet(liveCables, '#ffd24d', px, 0.07);
    if (ov.mode === 'luft') this.drawNet(ship.pipes, '#7fe6ff', px, 0.06);
    if (ov.mode === 'co2') this.drawNet(ship.co2Pipes, '#c7b6ff', px, 0.06);
    this.drawBroken(ship, px);

    // 6. Grid, only when it is on: triangle outlines on the floor
    if (ov.grid) {
      ctx.strokeStyle = 'rgba(150,190,220,.2)';
      ctx.lineWidth = px * 1.2;
      ctx.beginPath();
      for (const k of ship.floor) {
        const [i, j, d] = parseCell(k);
        const corners = cellCorners(i, j, d);
        corners.forEach(([x, y], n) => {
          const [x2, y2] = corners[(n + 1) % 3];
          ctx.moveTo(x, y);
          ctx.lineTo(x2, y2);
        });
      }
      ctx.stroke();
    }

    // Planned construction and relocations sit on the floor, under the machines
    this.drawOrders(ov.orders, px);
    this.drawRelocations(ov.relocations, px);

    // 6b. Scorch marks and flames (SM6 phase 10)
    this.drawFire(ovReal);

    // 7. Machine shadows
    const machines = ship.machineList();
    ctx.save();
    ctx.translate(0.06, 0.1);
    ctx.fillStyle = 'rgba(0,0,0,.4)';
    ctx.beginPath();
    for (const m of machines) for (const k of m.cells) this.tri(k, 0.96);
    ctx.fill();
    ctx.restore();

    // 8. Machines: solid sprites in the normal view; in the other views the sprite is faded and a status ring shows
    for (const m of machines) {
      const box = machineBox(m.cells);
      const look = ov.looks[m.anchor] ?? 'ok';
      const sprite = s >= SPRITE_MIN_SCALE ? this.sprites.get(m.type, false, box.size * s * this.dpr, look) : null;
      const status = this.statusOf(m.type, m.anchor, m.state, ov);
      if (sprite) {
        ctx.save();
        ctx.beginPath();
        for (const k of m.cells) this.tri(k, 1);
        ctx.clip();
        ctx.globalAlpha = (m.state === 'aus' ? 0.45 : 1) * (ov.mode === 'normal' ? 1 : 0.55);
        this.blit(sprite, box, m.facing);
        ctx.restore();
      } else {
        ctx.fillStyle = status?.fill ?? '#4b535c';
        ctx.beginPath();
        for (const k of m.cells) this.tri(k, 0.92);
        ctx.fill();
      }
      if (status) {
        // Status ring around the footprint: colour says the state in this view
        ctx.strokeStyle = status.ring;
        ctx.lineWidth = px * 3.5;
        this.strokeEdges(boundaryEdges(m.cells), status.ring, px * 3.5);
      }
      if (sprite && m.state === 'aktiv' && ov.powered.has(m.anchor)) this.animate(m.type, box, ov.simTime, ov.ventOn[m.anchor] === true);
      // Broken machines: yellow sparks flicker at a random point while powered, a red badge marks them (SM6 phase 3)
      if (look === 'broken' && ov.powered.has(m.anchor)) this.sparks(box, m.anchor, ov.simTime, px);
      if (look === 'broken') this.badge(box, '#ff7b7b', px);
      else if (ov.maintaining.includes(m.anchor)) this.badge(box, '#8a949e', px);
      if (sprite && (m.type === 'o2tank' || m.type === 'co2tank')) {
        this.gauge(box, m.facing, ov.tanks[m.anchor] ?? 0, m.type === 'o2tank' ? '#7fe6ff' : '#c7b6ff');
      }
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

    this.roomIcons(ov.roomFlags, px);

    this.vacuumLook(ship, ov, px, cam.scale);

    // 9. Walls, doors and hull, over the machines. Wall tiles are filled triangles (triangle-tiles §5), then their outline.
    ctx.fillStyle = '#4b535c';
    for (const k of ship.wallTiles) {
      const [i, j, d] = parseCell(k);
      const p = cellCorners(i, j, d);
      ctx.beginPath();
      ctx.moveTo(p[0][0], p[0][1]);
      for (let n = 1; n < p.length; n++) ctx.lineTo(p[n][0], p[n][1]);
      ctx.closePath();
      ctx.fill();
    }
    this.strokeChains(chainEdges(ship.outlines().walls), '#1d2126', 0.22, 0.2);
    this.strokeChains(chainEdges(ship.outlines().walls), '#737c85', 0.13, 0);
    const shut = new Set(ov.closedDoors);
    for (const d of ship.outlines().doors) this.door(d, '#e0b13a', !shut.has(d));
    // Sealed doors: a red bar across each door, drawn over the door itself (SM6 phase 10 / 12 fix: step 6b was under the doors)
    if (ov.sealedDoors.length) this.strokeEdges(ov.sealedDoors, '#ff7b7b', px * 2.4);
    this.strokeChains(hullChains, '#14181d', 0.36 + px * 2, 0);
    this.strokeChains(hullChains, '#7d8690', 0.24, 0);
    this.strokeChains(hullChains, '#a8b1ba', 0.07, 0);
    // Breaches in the hull
    if (ov.breaches.length) {
      this.strokeEdges(ov.breaches, '#ff3b3b', 0.2);
      this.dots(ov.breaches.map((e) => { const [a, b] = edgeWorld(e); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }), '#ff3b3b', 0.12);
      // Sparks circle each breach (SM6 phase 9): they run on the sim clock, so they stop when paused
      const sparks: Pt[] = [];
      ov.breaches.forEach((e, n) => {
        const [a, b] = edgeWorld(e);
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        for (let k = 0; k < 3; k++) {
          const th = ov.simTime * 6 + n * 2 + k * 2.1;
          sparks.push([mx + 0.25 * Math.cos(th), my + 0.25 * Math.sin(th)]);
        }
      });
      this.dots(sparks, '#ffd36b', 0.035);
    }
    // A reactor under an event flickers: brightness random between its factor and 1, changing every 0.15 sim s.
    // It gets an alert badge (SM6 phase 9).
    for (const u of ov.unstable) {
      const [x, y] = squareCenter(u.anchor);
      let h = 0;
      for (const ch of u.anchor) h = (h * 31 + ch.charCodeAt(0)) % 9973;
      const s = Math.sin(Math.floor(ov.simTime / 0.15) * 12.9898 + h) * 43758.5453;
      const bright = u.factor + (1 - u.factor) * (s - Math.floor(s));
      ctx.beginPath();
      ctx.arc(x, y, 0.45, 0, 7);
      ctx.fillStyle = `rgba(255,150,50,${0.1 + 0.4 * bright})`;
      ctx.fill();
      const bx = x + 0.3, by = y - 0.3;
      ctx.beginPath();
      ctx.arc(bx, by, 0.09, 0, 7);
      ctx.fillStyle = '#ffb86b';
      ctx.fill();
      ctx.fillStyle = '#05070b';
      ctx.fillRect(bx - 0.012, by - 0.05, 0.024, 0.07);
      ctx.fillRect(bx - 0.012, by + 0.03, 0.024, 0.024);
    }
    // Breach particles: 12 per new breach from an event, flying outward into space for 1.5 sim s, white to vacuum colour
    for (const b of ov.bursts) {
      const life = Math.min(1, b.age / 1.5);
      const r = Math.round(255 - (255 - 159) * life), g = Math.round(255 - (255 - 176) * life), bl = Math.round(255 - (255 - 200) * life);
      for (let k = 0; k < 12; k++) {
        const ang = b.ang + (k / 11 - 0.5) * 1.6;
        const dist = 0.3 + 1.6 * life;
        ctx.beginPath();
        ctx.arc(b.x + Math.cos(ang) * dist, b.y + Math.sin(ang) * dist, px * 2, 0, 7);
        ctx.fillStyle = `rgba(${r},${g},${bl},${1 - life})`;
        ctx.fill();
      }
    }
    if (ov.airlockDoors.length) this.strokeEdges(ov.airlockDoors, '#f0a04b', 0.14);
    this.dots(ov.worn.map((a) => { const [x, y] = squareCenter(a); return [x - 0.32, y + 0.32] as Pt; }), '#c9832b', 0.09);

    // 10. Corpses (grey cross), crew (figures) and ice chunks
    for (const k of ov.corpses) {
      const [x, y] = squareCenter(k.cell);
      ctx.beginPath();
      ctx.moveTo(x - 0.18, y - 0.18); ctx.lineTo(x + 0.18, y + 0.18);
      ctx.moveTo(x + 0.18, y - 0.18); ctx.lineTo(x - 0.18, y + 0.18);
      ctx.lineWidth = px * 3;
      ctx.strokeStyle = '#9aa3ad';
      ctx.stroke();
    }
    for (const c of ov.crew) this.drawCrew(c, ov, px);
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

    // 11. Glows: active, powered machines light up (additive, pulsing on the sim clock)
    if (s >= SPRITE_MIN_SCALE) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const m of machines) {
        if (m.state !== 'aktiv' || !ov.powered.has(m.anchor)) continue;
        const box = machineBox(m.cells);
        const r = box.size * (0.7 + 0.06 * Math.sin(ov.simTime * 3 + box.cx));
        const g = ctx.createRadialGradient(box.cx, box.cy, 0, box.cx, box.cy, r);
        g.addColorStop(0, 'rgba(120,200,255,.16)');
        g.addColorStop(1, 'rgba(120,200,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(box.cx, box.cy, r, 0, 7);
        ctx.fill();
      }
      ctx.restore();
    }

    // 12. Holograms, selection and previews
    this.drawGhosts(ov.ghosts, s, ov.simTime);
    if (ov.hoverRoom && ov.hoverRoom !== ov.selectedRoom) this.outlineRoom(ov.hoverRoom, 'rgba(255,255,255,.35)', px * 1.5);
    if (ov.selectedRoom) this.outlineRoom(ov.selectedRoom, 'rgba(120,220,255,.95)', px * 2.5);
    // The selected machine: a tinted footprint with a bright outline (SM6 phase 12)
    if (ov.selectedMachine) {
      const t = ship.machines.get(ov.selectedMachine);
      if (t) {
        const cells = machineCells(t, ov.selectedMachine);
        ctx.fillStyle = 'rgba(120,220,255,.22)';
        ctx.beginPath();
        for (const k of cells) this.tri(k, 0.96);
        ctx.fill();
        this.outlineCells(cells, 'rgba(160,235,255,1)', px * 2.5);
      }
    }
    if (ov.machinePreview) {
      ctx.fillStyle = ov.machinePreview.ok ? 'rgba(95,224,138,.45)' : 'rgba(255,93,93,.45)';
      ctx.beginPath();
      for (const k of ov.machinePreview.cells) this.tri(k, 0.92);
      ctx.fill();
    }
    if (ov.brushCells.length) {
      ctx.fillStyle = ov.brushMode === 'add' ? 'rgba(95,224,138,.35)' : 'rgba(255,93,93,.35)';
      ctx.beginPath();
      for (const k of ov.brushCells) this.tri(k, 0.94);
      ctx.fill();
    }
    if (ov.edgePreview.length) {
      const col = ov.edgeMode === 'wall' ? 'rgba(160,220,255,.9)' : ov.edgeMode === 'door' ? 'rgba(255,211,77,.95)' : 'rgba(255,93,93,.9)';
      this.strokeEdges(ov.edgePreview, col, 0.18);
    }
    for (const [lx, ly] of ov.leakDots) {
      const [mx, my] = latticeToWorld([lx, ly]);
      ctx.beginPath();
      ctx.arc(mx, my, Math.max(0.07, px * 2.5), 0, 7);
      ctx.fillStyle = 'rgba(255,70,70,.95)';
      ctx.fill();
    }
    if (ov.latticeMarker) {
      const [mx, my] = latticeToWorld(ov.latticeMarker);
      ctx.beginPath();
      ctx.arc(mx, my, Math.max(0.09, px * 3), 0, 7);
      ctx.fillStyle = 'rgba(160,220,255,.95)';
      ctx.fill();
    }
  }

  /** The colour and ring of a machine in the current view: null in the normal view. */
  private statusOf(type: string, anchor: string, state: string, ov: Overlay): { fill: string; ring: string } | null {
    if (ov.mode === 'normal') return null;
    const off = { fill: '#4a525b', ring: '#4a525b' };
    if (state === 'aus') return off;
    if (ov.mode === 'energie') {
      if (ov.unpowered.has(anchor)) return { fill: '#ff5d5d', ring: '#ff5d5d' };
      if (ov.powered.has(anchor)) return { fill: '#5fe08a', ring: '#5fe08a' };
      return { fill: '#ff5d5d', ring: '#5fe08a' }; // suppliers (reactor, battery): green while they work
    }
    if (ov.mode === 'wasser' && !WATER_CYCLE.has(type)) return off;
    const iss = ov.issues.get(anchor);
    if (!iss) return { fill: '#5fe08a', ring: '#5fe08a' };
    const col = iss.level === 'fail' ? '#ff5d5d' : '#ffb86b';
    return { fill: col, ring: col };
  }

  /** Draws a crew member: a figure facing the way they walk, bobbing while they move, lying down when not awake. */
  /**
   * Open-to-space edges and rooms in vacuum or exposed (SM6 phase 2). Drawn over the floor, under the hull outline:
   * exposed rooms get a light tint, vacuum rooms a stronger one with a frost-blue label at zoom 24 and up.
   */
  private vacuumLook(ship: Ship, ov: Overlay, px: number, scale: number): void {
    const { ctx } = this;
    if (ov.exposedRooms.length) {
      ctx.fillStyle = 'rgba(120,150,190,0.15)';
      ctx.beginPath();
      for (const a of ov.exposedRooms) {
        if (ov.vacuumRooms.includes(a)) continue;
        for (const k of ship.roomAt(a)?.cells ?? []) this.tri(k, 1);
      }
      ctx.fill();
    }
    if (ov.vacuumRooms.length) {
      ctx.fillStyle = 'rgba(120,150,190,0.35)';
      ctx.beginPath();
      for (const a of ov.vacuumRooms) for (const k of ship.roomAt(a)?.cells ?? []) this.tri(k, 1);
      ctx.fill();
    }
    if (ov.openEdges.length) {
      ctx.strokeStyle = 'rgba(159,176,200,0.8)';
      ctx.lineWidth = px * 2;
      ctx.setLineDash([px * 6, px * 4]);
      ctx.beginPath();
      for (const e of ov.openEdges) {
        const [a, b] = edgeWorld(e);
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath();
      for (const e of ov.openEdges) {
        const [a, b] = edgeWorld(e);
        for (const t of [1 / 3, 2 / 3]) {
          const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
          ctx.moveTo(x + px * 1.5, y);
          ctx.arc(x, y, px * 1.5, 0, 7);
        }
      }
      ctx.fill();
    }
    if (scale >= 24 && ov.vacuumRooms.length) {
      ctx.font = `600 ${px * 11}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = px * 3;
      ctx.strokeStyle = 'rgba(0,0,0,.75)';
      ctx.fillStyle = '#9fb0c8';
      for (const a of ov.vacuumRooms) {
        const [x, y] = centroid(...parseCell(a));
        ctx.strokeText('VACUUM', x, y);
        ctx.fillText(tr('VACUUM'), x, y);
      }
    }
  }

  /** Warning icons in rooms with a breach, no power or bad air (SM6 phase 1). Sized in screen pixels. */
  private roomIcons(flags: Map<string, Set<string>> | undefined, px: number): void {
    if (!flags || !flags.size) return;
    const { ctx } = this;
    const r = 8 * px;
    const glyph: Record<string, [string, string]> = { breach: ['!', '#ff7b7b'], vacuum: ['V', '#9fb0c8'], open: ['O', '#ffb86b'], noPower: ['P', '#ffb86b'], badAir: ['A', '#ffb86b'], broken: ['B', '#ffb86b'], fire: ['F', '#ff7b7b'] };
    for (const [anchor, set] of flags) {
      const list = ['breach', 'vacuum', 'open', 'noPower', 'badAir', 'broken', 'fire'].filter((f) => set.has(f));
      const [x, y] = squareCenter(anchor);
      list.forEach((f, n) => {
        const [g, col] = glyph[f];
        const cx = x + (n - (list.length - 1) / 2) * r * 2.4;
        const cy = y + 0.3;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, 7);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = px * 1.5;
        ctx.strokeStyle = '#05070b';
        ctx.stroke();
        ctx.font = `700 ${r * 1.5}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#05070b';
        ctx.fillText(g, cx, cy);
      });
    }
  }

  private drawCrew(c: CrewView, ov: Overlay, px: number): void {
    const { ctx } = this;
    const lying = c.state !== 'awake';
    ctx.save();
    ctx.translate(c.x, c.y + (c.moving && !lying ? 0.025 * Math.sin(ov.simTime * 12 + c.id) : 0));
    ctx.rotate(Math.atan2(c.dy, c.dx));
    ctx.lineWidth = px * 2;
    ctx.strokeStyle = 'rgba(0,0,0,.7)';
    ctx.fillStyle = c.bodyColor ?? CREW_COLORS[c.state] ?? '#ffffff';
    ctx.beginPath();
    if (lying) ctx.ellipse(0, 0, 0.2, 0.11, 0, 0, 7);
    else ctx.ellipse(0, 0, 0.16, 0.12, 0, 0, 7);
    ctx.fill();
    ctx.stroke();
    if (!lying) {
      ctx.beginPath();
      ctx.arc(0.1, 0, 0.07, 0, 7);
      ctx.fillStyle = '#f2ead8';
      ctx.fill();
      ctx.stroke();
    }
    if (c.shellColor) {
      // A shell item on the torso: a thin outline in its colour (E4)
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.19, 0.145, 0, 0, 7);
      ctx.strokeStyle = c.shellColor;
      ctx.lineWidth = px;
      ctx.stroke();
    }
    if (c.carry === 'machine') {
      ctx.fillStyle = '#c8d0d8';
      ctx.fillRect(0.14, -0.2, 0.14, 0.14);
      ctx.strokeRect(0.14, -0.2, 0.14, 0.14);
    } else if (c.carry === 'corpse') {
      ctx.fillStyle = '#9aa3ad';
      ctx.beginPath();
      ctx.arc(0.2, 0.14, 0.07, 0, 7);
      ctx.fill();
    }
    ctx.restore();
    if (c.suited) {
      // Suit air low: the ring turns amber and blinks once a second on the sim clock
      const blink = c.suitLow && Math.floor(ov.simTime) % 2 === 0;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 0.24, 0, 7);
      ctx.lineWidth = px * 1.5;
      ctx.strokeStyle = c.openSeal && c.decompressing ? '#ff5c5c' : blink || !c.suitLow ? '#7fd6ff' : '#ffb86b';
      ctx.stroke();
    }
    if (c.decompressing) {
      // Pulsing vacuum ring, between 50 and 100 % opacity every 0.8 sim s
      const k = 0.5 + 0.25 * (1 + Math.sin((ov.simTime * 2 * Math.PI) / 0.8));
      ctx.beginPath();
      ctx.arc(c.x, c.y, 0.3, 0, 7);
      ctx.lineWidth = px * 2;
      ctx.strokeStyle = `rgba(159,176,200,${k})`;
      ctx.stroke();
    }
    if (c.rescueWait) {
      // Alert badge above the victim's left shoulder while nobody is on the rescue
      const bx = c.x - 0.24, by = c.y - 0.26;
      ctx.beginPath();
      ctx.arc(bx, by, 0.09, 0, 7);
      ctx.fillStyle = '#ff5c5c';
      ctx.fill();
      ctx.fillStyle = '#05070b';
      ctx.fillRect(bx - 0.012, by - 0.05, 0.024, 0.07);
      ctx.fillRect(bx - 0.012, by + 0.03, 0.024, 0.024);
    }
    if (c.injured) {
      // Red cross above the crew member's right shoulder
      const cx = c.x + 0.22, cy = c.y - 0.22;
      ctx.fillStyle = '#ff5c5c';
      ctx.strokeStyle = '#05070b';
      ctx.lineWidth = px;
      ctx.fillRect(cx - 0.045, cy - 0.13, 0.09, 0.26);
      ctx.fillRect(cx - 0.13, cy - 0.045, 0.26, 0.09);
      ctx.strokeRect(cx - 0.045, cy - 0.13, 0.09, 0.26);
      ctx.strokeRect(cx - 0.13, cy - 0.045, 0.26, 0.09);
    }
    if (c.id === ov.highlightCrew) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 0.27, 0, 7);
      ctx.lineWidth = px * 3;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  }

  /** Strokes chains of points with rounded joins: the hull and walls as one line each. */
  private strokeChains(chains: Pt[][], color: string, width: number, extra: number): void {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = width + extra;
    ctx.beginPath();
    for (const c of chains) {
      c.forEach(([x, y], n) => (n === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    }
    ctx.stroke();
  }

  /** Draws a sprite centred on a machine's box, turned by its facing in 45° steps. */
  /** Two short sparks (3 screen px) at random points of the box, changing every 0.4 sim s. */
  private sparks(box: Box, anchor: string, t: number, px: number): void {
    const ctx = this.ctx;
    const step = Math.floor(t / 0.4);
    ctx.strokeStyle = '#ffd36b';
    ctx.lineWidth = px;
    for (let k = 0; k < 2; k++) {
      const x = box.cx - box.size / 2 + hash01(`${anchor}|${step}|${k}|x`) * box.size;
      const y = box.cy - box.size / 2 + hash01(`${anchor}|${step}|${k}|y`) * box.size;
      const a = hash01(`${anchor}|${step}|${k}|a`) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * 3 * px, y + Math.sin(a) * 3 * px);
      ctx.stroke();
    }
  }

  /** A small status dot at the top right corner of a machine box. */
  private badge(box: Box, colour: string, px: number): void {
    const ctx = this.ctx;
    const x = box.cx + box.size / 2 - 0.12, y = box.cy - box.size / 2 + 0.12;
    ctx.beginPath();
    ctx.arc(x, y, 3 * px, 0, 7);
    ctx.fillStyle = colour;
    ctx.fill();
  }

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
  /** Tank fill gauge (SM6 spec p00 §4.3): four segments on the right, lit above 12.5, 37.5, 62.5 and 87.5 % full. */
  private gauge(box: Box, facing: number, stored: number, colour: string): void {
    const { ctx } = this;
    const fill = Math.max(0, Math.min(1, stored / TANK_CAPACITY));
    ctx.save();
    ctx.translate(box.cx, box.cy);
    ctx.rotate((facing * Math.PI) / 4);
    ctx.strokeStyle = colour;
    ctx.lineWidth = box.size * 0.04;
    ctx.lineCap = 'round';
    for (let k = 0; k < 4; k++) {
      if (fill <= (2 * k + 1) / 8) continue;
      const a0 = ((-60 + k * 30 + 1) * Math.PI) / 180;
      const a1 = ((-60 + (k + 1) * 30 - 1) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(0, 0, box.size * 0.42, a0, a1);
      ctx.stroke();
    }
    ctx.restore();
  }

  private animate(type: string, box: Box, t: number, on: boolean): void {
    const { ctx } = this;
    const { cx, cy, size } = box;
    ctx.save();
    switch (type) {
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
      case 'luftpumpe': {
        // Fan: five blades turning one turn per sim second
        const fx = cx - size * 0.14;
        const r = size * 0.2;
        ctx.strokeStyle = 'rgba(230,240,248,.85)';
        ctx.lineWidth = size * 0.04;
        for (let k = 0; k < 5; k++) {
          const a = t * Math.PI * 2 + (k * Math.PI * 2) / 5;
          ctx.beginPath();
          ctx.moveTo(fx, cy);
          ctx.lineTo(fx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9);
          ctx.stroke();
        }
        break;
      }
      case 'o2auslass':
      case 'o2ansaug':
      case 'co2einlass':
      case 'co2ansaug': {
        // Vent arrow pulses (opacity 0.4 to 1, period 1.5 sim s) while the vent moves gas
        if (!on) break;
        const alpha = 0.7 + 0.3 * Math.sin((t * Math.PI * 2) / 1.5);
        const o2 = type.startsWith('o2');
        ctx.fillStyle = o2 ? `rgba(127,230,255,${alpha})` : `rgba(199,182,255,${alpha})`;
        const square = type.startsWith('co2');
        ctx.beginPath();
        ctx.arc(cx, square ? cy - size * 0.42 : cy - size * 0.2, size * 0.04, 0, 7);
        ctx.fill();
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

  /** Planned construction (M5.5): dashed outlines, cyan to build, red to take down. */
  /** Scorch marks, flames and glow on burning triangles; sealed doors; open emergency vents (SM6 phase 10). */
  private drawFire(ov: Overlay): void {
    const ctx = this.ctx;
    for (const [k, t] of Object.entries(ov.scorch)) {
      const age = (ov.simTime - t) / (SCORCH_FADE_DAYS * DAY_SECONDS);
      if (age >= 1) continue;
      ctx.fillStyle = `rgba(20,14,10,${(0.45 * (1 - age)).toFixed(3)})`;
      ctx.beginPath();
      this.tri(k, 1);
      ctx.fill();
    }
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [k, I] of Object.entries(ov.fire)) {
      const [x, y] = centroid(...parseCell(k));
      ctx.beginPath();
      this.tri(k, 1);
      ctx.fillStyle = `rgba(255,120,40,${(0.7 * I).toFixed(3)})`;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, 0.8, 0, 7);
      ctx.fillStyle = `rgba(255,170,60,${(0.25 * I).toFixed(3)})`;
      ctx.fill();
    }
    ctx.restore();
    // Flame tongues: one to three per triangle, by intensity. Each sways on its own phase; still with reduced motion
    for (const [k, I] of Object.entries(ov.fire)) {
      const [x, y] = centroid(...parseCell(k));
      const n = I < 0.3 ? 1 : I < 0.7 ? 2 : 3;
      for (let t = 0; t < n; t++) {
        const ph = fireHash(k + '|' + t);
        const period = 0.6 + 0.4 * ph;
        const sway = reduce ? 0 : Math.sin((ov.simTime * 2 * Math.PI) / period + ph * 6.28) * 0.26;
        const h = 0.3 * (reduce ? 1 : 1 + 0.2 * Math.sin((ov.simTime * 2 * Math.PI) / period + ph * 3));
        const bx = x + (t - (n - 1) / 2) * 0.22;
        const by = y + 0.18;
        const tx = bx + Math.sin(sway) * h, ty = by - Math.cos(sway) * h;
        for (const [col, w] of [['#ffd24d', 0.11], ['#ff8a2a', 0.06]] as const) {
          ctx.beginPath();
          ctx.moveTo(bx - w, by);
          ctx.quadraticCurveTo(bx - w * 1.4, by - h * 0.5, tx, ty);
          ctx.quadraticCurveTo(bx + w * 1.4, by - h * 0.5, bx + w, by);
          ctx.closePath();
          ctx.fillStyle = col;
          ctx.fill();
        }
      }
    }
    // Open emergency vents: a dark gap in the hatch
    for (const v of ov.ventOpen) {
      const [x, y] = squareCenter(v);
      ctx.beginPath();
      ctx.arc(x, y, 0.3, 0, 7);
      ctx.fillStyle = 'rgba(5,7,11,.85)';
      ctx.fill();
    }
  }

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
        if (o.what === 'wall') {
          // Wall orders are per triangle (triangle-tiles §3.8): outline the triangle
          const p = cellCorners(...parseCell(o.key));
          ctx.moveTo(p[0][0], p[0][1]);
          for (let n = 1; n < p.length; n++) ctx.lineTo(p[n][0], p[n][1]);
          ctx.closePath();
        } else if (o.what === 'door') {
          // A door order is a square: outline it
          const [i, j] = o.key.split(',').map(Number);
          ctx.rect(i, j, 1, 1);
        } else if (o.what === 'diagonalDoor') {
          // A diagonal door order is its two squares: outline both
          for (const sq of o.key.split(';')) {
            const [i, j] = sq.split(',').map(Number);
            ctx.rect(i, j, 1, 1);
          }
        } else if (o.what === 'cable' || o.what === 'pipe' || o.what === 'co2pipe') {
          const [x, y] = centroid(...parseCell(o.key));
          ctx.moveTo(x + 0.12, y);
          ctx.arc(x, y, 0.12, 0, 7);
        } else if (o.what === 'machine') {
          const [x, y] = squareCenter(o.key);
          ctx.rect(x - 0.45, y - 0.45, 0.9, 0.9);
        } else {
          this.tri(o.key, 0.9);
        }
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  /** A marker on each machine that is to be moved, and a dashed line to where it goes. */
  private drawRelocations(list: { from: string; to: string }[], px: number): void {
    if (!list.length) return;
    const { ctx } = this;
    ctx.strokeStyle = '#c08bff';
    ctx.lineWidth = Math.max(px * 1.5, 0.05);
    ctx.setLineDash([px * 3, px * 3]);
    ctx.beginPath();
    for (const r of list) {
      const [x1, y1] = squareCenter(r.from);
      const [x2, y2] = squareCenter(r.to);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#c08bff';
    ctx.beginPath();
    for (const r of list) {
      const [x, y] = squareCenter(r.from);
      ctx.moveTo(x + 0.22, y);
      ctx.arc(x, y, 0.22, 0, 7);
    }
    ctx.fill();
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

  /**
   * A door across its square side. Shut: the leaf fills the gap. Open: the leaf is slid back to both ends and a dashed
   * walkway crosses the gap, along the way crew pass through it.
   */
  private door(edge: string, color: string, open: boolean): void {
    const { ctx } = this;
    const [a, b] = edgeWorld(edge);
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1];
    const seg = (f0: number, f1: number, col: string, w: number) => {
      ctx.beginPath();
      ctx.moveTo(mx + dx * f0, my + dy * f0);
      ctx.lineTo(mx + dx * f1, my + dy * f1);
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.stroke();
    };
    if (!open) {
      seg(-0.5, 0.5, '#1d2126', 0.26);
      seg(-0.38, 0.38, color, 0.15);
      seg(-0.04, 0.04, '#1d2126', 0.17);
      return;
    }
    seg(-0.5, -0.34, '#1d2126', 0.26);
    seg(0.34, 0.5, '#1d2126', 0.26);
    seg(-0.38, -0.34, color, 0.15);
    seg(0.34, 0.38, color, 0.15);
    // The walkway: the passage through the gap, perpendicular to the wall
    ctx.beginPath();
    ctx.setLineDash([0.08, 0.08]);
    ctx.moveTo(mx - dy * 0.5, my + dx * 0.5);
    ctx.lineTo(mx + dy * 0.5, my - dx * 0.5);
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.05;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private outlineRoom(room: Room, color: string, width: number): void {
    this.outlineCells(room.cells, color, width);
  }

  /** Outline of a set of triangles: the edges that lead out of the set */
  private outlineCells(cells: string[], color: string, width: number): void {
    const inSet = new Set(cells);
    const edges: string[] = [];
    for (const k of cells) {
      const [i, j, d] = parseCell(k);
      for (const e of EDGE_INDICES) if (!inSet.has(cellKey(...neighbor(i, j, d, e)))) edges.push(edgeKey(i, j, d, e));
    }
    this.strokeEdges(edges, color, width);
  }
}

/** O2 level in kPa: red (too low, below O2_TARGET_MIN), green (fine), violet (too high, above O2_SAFE_MAX). */
function o2Color(kpa: number): string {
  if (kpa < O2_TARGET_MIN) return 'hsla(0, 75%, 45%, 0.7)';
  if (kpa > O2_SAFE_MAX) return 'hsla(280, 65%, 55%, 0.7)';
  return 'hsla(130, 60%, 45%, 0.35)';
}

/** CO2 level in kPa: clear (fine), yellow (above CO2_SAFE_MAX), red (above CO2_SUFFOCATE). */
function co2Color(kpa: number): string {
  if (kpa > CO2_SUFFOCATE) return 'hsla(0, 80%, 50%, 0.8)';
  if (kpa > CO2_SAFE_MAX) return 'hsla(50, 85%, 55%, 0.6)';
  return 'hsla(200, 30%, 80%, 0.12)';
}
