// The menu background (M2, Main menu plan §6.2): the ship from mockups/ship-topdown.html, ported. The triangle grid,
// rooms, doors, the pre-drawn ship, the animated parts and the walking crew are kept. Panels, overlays, hover and
// room info are left out: the background cannot be clicked. The mockup file itself stays untouched.

/** Real seconds for one camera drift cycle (plan §3) */
export const DRIFT_PERIOD_S = 40;
/** The background's frame cap (plan §3) */
export const MENU_FPS = 30;
/** The canvas renders at half resolution; the browser's upscaling softens it (plan §3) */
export const BACKDROP_SCALE = 0.5;
/** The ship's height as a share of the screen height: zoomed out a bit from the mockup's fit (plan §6.2 says 70 %) */
const SHIP_FILL = 0.5;

export interface Backdrop {
  start(): void;
  stop(): void;
  /** Frees the canvas and the scene: called when the game starts (plan §6.2) */
  dispose(): void;
}

type Pt = [number, number];
type G = CanvasRenderingContext2D;

// ---------- Helpers ----------
function rng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Triangle grid ----------
// Equilateral triangles, alternating point up / point down. Grid lines run horizontal and at ±60°.
const T = 14, HT = T / 2, TH = (T * Math.sqrt(3)) / 2, MX = 100, MY = 40, COLS = 142, ROWS = 31;
const WORLD_W = MX * 2 + (COLS + 1) * HT, WORLD_H = MY * 2 + ROWS * TH;
const P = (m: number, j: number): Pt => [MX + m * HT, MY + j * TH];
const isUp = (c: number, r: number) => ((c + r) & 1) === 0;
function triPts(c: number, r: number): Pt[] {
  const x0 = MX + c * HT, y = MY + r * TH;
  return isUp(c, r) ? [[x0, y + TH], [x0 + HT, y], [x0 + T, y + TH]] : [[x0, y], [x0 + T, y], [x0 + HT, y + TH]];
}
function cen(c: number, r: number): Pt {
  return [MX + c * HT + HT, MY + r * TH + (isUp(c, r) ? (2 * TH) / 3 : TH / 3)];
}
/** Edge 0 = left (diagonal), 1 = right (diagonal), 2 = horizontal */
function edgePts(c: number, r: number, e: number): [Pt, Pt] {
  const p = triPts(c, r);
  if (isUp(c, r)) return e === 0 ? [p[0], p[1]] : e === 1 ? [p[1], p[2]] : [p[2], p[0]];
  return e === 0 ? [p[0], p[2]] : e === 1 ? [p[2], p[1]] : [p[0], p[1]];
}
function nb(c: number, r: number, e: number): [number, number] {
  return e === 0 ? [c - 1, r] : e === 1 ? [c + 1, r] : isUp(c, r) ? [c, r + 1] : [c, r - 1];
}
const opp = (e: number) => (e === 2 ? 2 : 1 - e);

// ---------- Ship plan: rooms as polygons on lattice points ----------
type Lattice = [number, number][];
function trap(m0: number, m1: number, ja: number, jb: number, s0: number, s1: number): Lattice {
  const k = Math.abs(jb - ja);
  return [[m0, ja], [m1, ja], [m1 + s1 * k, jb], [m0 + s0 * k, jb]];
}
const POLY: Record<string, Lattice> = {
  c: [[21, 14], [127, 14], [128, 15], [127, 16], [21, 16], [20, 15]],
  E: [[13, 6], [29, 6], [21, 14], [20, 15], [21, 16], [28, 23], [12, 23], [4, 15]],
  R: trap(21, 55, 14, 4, 1, -1), Y: trap(55, 63, 14, 7, -1, 1), A: trap(63, 97, 14, 4, 1, -1),
  Q: trap(97, 105, 14, 5, -1, 1), S: trap(105, 127, 14, 8, 1, -1),
  W: trap(21, 45, 16, 23, 1, -1), H: trap(45, 57, 16, 27, -1, 1), F: trap(57, 91, 16, 25, 1, -1),
  M: trap(91, 99, 16, 23, -1, 1), L: trap(99, 127, 16, 22, 1, -1),
  B: [[121, 8], [131, 8], [138, 15], [131, 22], [121, 22], [127, 16], [128, 15], [127, 14]],
};
const POLYW: Record<string, Pt[]> = Object.fromEntries(
  Object.entries(POLY).map(([k, v]) => [k, v.map(([m, j]) => P(m, j))]),
);
function inPoly(x: number, y: number, pts: Pt[]): boolean {
  let ins = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

const grid: (string | null)[][] = [...Array(ROWS)].map(() => Array(COLS).fill(null));
for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    const [x, y] = cen(c, r);
    for (const k in POLYW) if (inPoly(x, y, POLYW[k])) { grid[r][c] = k; break; }
  }
}
const cell = (c: number, r: number): string | null =>
  r >= 0 && r < ROWS && c >= 0 && c < COLS ? grid[r][c] : null;

/** Floor colour per room (the mockup's ROOMS table, floors only) */
const FLOOR: Record<string, string> = {
  B: '#28303c', S: '#2b3443', R: '#283035', E: '#38332e', Q: '#36333d', M: '#3a4045', L: '#333845',
  W: '#3a2f2f', A: '#29362f', F: '#30352a', H: '#2a343d', Y: '#30332c', c: '#25282c',
};

// ---------- Rooms: cells, centre, doors ----------
interface RoomInfo { cells: [number, number][]; cx: number; cy: number; mid: [number, number] }
const info: Record<string, RoomInfo> = {};
for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    const k = grid[r][c];
    if (!k) continue;
    (info[k] ??= { cells: [], cx: 0, cy: 0, mid: [0, 0] }).cells.push([c, r]);
  }
}
for (const k in info) {
  const o = info[k];
  let sx = 0, sy = 0;
  for (const [c, r] of o.cells) { const [x, y] = cen(c, r); sx += x; sy += y; }
  o.cx = sx / o.cells.length;
  o.cy = sy / o.cells.length;
  let bd = 1e9;
  for (const [c, r] of o.cells) {
    const [x, y] = cen(c, r);
    const d = (x - o.cx) ** 2 + (y - o.cy) ** 2;
    if (d < bd) { bd = d; o.mid = [c, r]; }
  }
}

const ek = (c: number, r: number, e: number) => c + ',' + r + ',' + e;
const doors = new Set<string>();
let airlock: [number, number, number] | null = null;
function addDoor(c: number, r: number, e: number): void {
  doors.add(ek(c, r, e));
  const [c2, r2] = nb(c, r, e);
  doors.add(ek(c2, r2, opp(e)));
}
for (const k in info) {
  if (k === 'c') continue;
  const cand: [number, number, number, number][] = [];
  for (const [c, r] of info[k].cells) {
    for (let e = 0; e < 3; e++) {
      const [c2, r2] = nb(c, r, e);
      if (cell(c2, r2) === 'c') {
        const [a, b] = edgePts(c, r, e);
        cand.push([c, r, e, ((a[1] + b[1]) / 2) * 0.001 + (a[0] + b[0]) / 2]);
      }
    }
  }
  cand.sort((a, b) => a[3] - b[3]);
  const picks = info[k].cells.length > 150 ? [Math.floor(cand.length * 0.3), Math.floor(cand.length * 0.7)] : [cand.length >> 1];
  for (const p of picks) if (cand[p]) addDoor(cand[p][0], cand[p][1], cand[p][2]);
}
{
  let bd = 1e9;
  const [ax] = P(51, 27);
  for (const [c, r] of info.H.cells) {
    if (!isUp(c, r)) continue;
    const [c2, r2] = nb(c, r, 2);
    if (cell(c2, r2) !== null) continue;
    const d = Math.abs(cen(c, r)[0] - ax);
    if (d < bd) { bd = d; airlock = [c, r, 2]; }
  }
}
function canMove(c: number, r: number, e: number): [number, number] | null {
  const a = cell(c, r);
  const [c2, r2] = nb(c, r, e);
  const b = cell(c2, r2);
  if (!b) return null;
  return a === b || doors.has(ek(c, r, e)) ? [c2, r2] : null;
}
function path(from: [number, number], to: [number, number]): [number, number][] {
  const key = (p: [number, number]) => p[0] + ',' + p[1];
  const prev: Record<string, [number, number] | null> = { [key(from)]: null };
  const q: [number, number][] = [from];
  while (q.length) {
    const p = q.shift()!;
    if (p[0] === to[0] && p[1] === to[1]) break;
    for (let e = 0; e < 3; e++) {
      const n = canMove(p[0], p[1], e);
      if (n && !(key(n) in prev)) { prev[key(n)] = p; q.push(n); }
    }
  }
  const out: [number, number][] = [];
  let p: [number, number] | null | undefined = to;
  while (p) { out.unshift(p); p = prev[key(p)]; }
  return out;
}

// ---------- Drawing helpers ----------
function triPath(ctx: G, c: number, r: number, f = 1): void {
  const p = triPts(c, r);
  const [cx, cy] = cen(c, r);
  ctx.beginPath();
  p.forEach(([x, y], i) => {
    const px = cx + (x - cx) * f, py = cy + (y - cy) * f;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  });
  ctx.closePath();
}
function rr(ctx: G, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const t = f < 0 ? 0 : 255, p = Math.abs(f);
  return `rgb(${Math.round((t - r) * p + r)},${Math.round((t - g) * p + g)},${Math.round((t - b) * p + b)})`;
}
function asteroid(ctx: G, x: number, y: number, rad: number, col: string, seed: number): void {
  const rn = rng(seed);
  ctx.beginPath();
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, d = rad * (0.72 + rn() * 0.35);
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
  const gr = ctx.createRadialGradient(x - rad * 0.4, y - rad * 0.4, rad * 0.1, x, y, rad * 1.1);
  gr.addColorStop(0, shade(col, 0.35));
  gr.addColorStop(1, shade(col, -0.55));
  ctx.fillStyle = gr;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.4)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(x + (rn() - 0.5) * rad, y + (rn() - 0.5) * rad, rad * 0.12 * (0.5 + rn()), 0, 7);
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    ctx.fill();
  }
}
function console_(ctx: G, x: number, y: number, w: number, h: number, col: string, rot = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  rr(ctx, -w / 2, -h / 2, w, h, 1.5);
  ctx.fillStyle = '#4b535c';
  ctx.fill();
  ctx.strokeStyle = '#1d2126';
  ctx.lineWidth = 0.7;
  ctx.stroke();
  rr(ctx, -w / 2 + 1.5, -h / 2 + 1.2, w - 3, h * 0.45, 1);
  ctx.fillStyle = col;
  ctx.globalAlpha = 0.85;
  ctx.fill();
  ctx.restore();
}
function chair(ctx: G, x: number, y: number, rot = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  rr(ctx, -3, -3, 6, 6, 2);
  ctx.fillStyle = '#232a31';
  ctx.fill();
  rr(ctx, -3, 2, 6, 1.8, 1);
  ctx.fillStyle = '#5a646e';
  ctx.fill();
  ctx.restore();
}
function bed(ctx: G, x: number, y: number, col: string): void {
  rr(ctx, x - 4.5, y - 8, 9, 16, 1.5);
  ctx.fillStyle = '#5b636c';
  ctx.fill();
  ctx.strokeStyle = '#1d2126';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  rr(ctx, x - 3.6, y - 2.5, 7.2, 9.6, 1);
  ctx.fillStyle = col;
  ctx.fill();
  rr(ctx, x - 3.3, y - 7, 6.6, 3.6, 1.2);
  ctx.fillStyle = '#dfe4ea';
  ctx.fill();
}
function crate(ctx: G, x: number, y: number, s: number, col: string): void {
  ctx.fillStyle = col;
  ctx.fillRect(x - s / 2, y - s / 2, s, s);
  ctx.strokeStyle = 'rgba(0,0,0,.45)';
  ctx.lineWidth = 0.6;
  ctx.strokeRect(x - s / 2, y - s / 2, s, s);
  ctx.beginPath();
  ctx.moveTo(x - s / 2, y - s / 2);
  ctx.lineTo(x + s / 2, y + s / 2);
  ctx.moveTo(x + s / 2, y - s / 2);
  ctx.lineTo(x - s / 2, y + s / 2);
  ctx.strokeStyle = 'rgba(0,0,0,.2)';
  ctx.stroke();
}
function tank(ctx: G, x: number, y: number, rad: number, c1: string, c2: string): void {
  ctx.beginPath();
  ctx.arc(x, y, rad + 1.5, 0, 7);
  ctx.fillStyle = '#59616a';
  ctx.fill();
  ctx.strokeStyle = '#1d2126';
  ctx.lineWidth = 0.7;
  ctx.stroke();
  const gr = ctx.createRadialGradient(x - rad * 0.35, y - rad * 0.35, 1, x, y, rad);
  gr.addColorStop(0, c1);
  gr.addColorStop(1, c2);
  ctx.beginPath();
  ctx.arc(x, y, rad, 0, 7);
  ctx.fillStyle = gr;
  ctx.fill();
}
function pipe(ctx: G, pts: Pt[], col = '#6b737b', w = 1.6): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = '#1d2126';
  ctx.lineWidth = w + 1.2;
  ctx.stroke();
  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  ctx.stroke();
}
function bench(ctx: G, m0: number, m1: number, j: number, col: string): [number, number, number] {
  const [x0, y] = P(m0, j), [x1] = P(m1, j);
  rr(ctx, x0, y - 4, x1 - x0, 8, 1.5);
  ctx.fillStyle = col;
  ctx.fill();
  ctx.strokeStyle = '#1d2126';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  return [x0, x1, y];
}

// Positions of the animated parts
const NOZZLES: [number, number][] = [[10, 9], [4, 15], [10, 21]];
const CORE = P(38, 9.6), RADAR = P(116, 11.6), SPHERE = P(120, 18.4), HOLO = P(131, 15);
const ALGAE: Pt[] = [];
for (const j of [7, 11.6]) for (const m of [74.5, 78.5, 82.5, 86.5]) ALGAE.push(P(m, j));

/** The ship drawn once, at three times the world scale (the mockup's static layer). */
function buildShipLayer(): HTMLCanvasElement {
  const K = 3;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(WORLD_W * K);
  canvas.height = Math.round(WORLD_H * K);
  const g = canvas.getContext('2d')!;
  g.scale(K, K);
  g.lineJoin = 'round';
  g.lineCap = 'round';

  // Radiators above the reactor
  for (let i = 0; i < 4; i++) {
    const [x, y] = P(32.2 + i * 3.1, 1.1);
    g.fillStyle = '#3d4650';
    g.fillRect(x + 6, y + 24, 3, P(0, 4)[1] - y - 24);
    const gr = g.createLinearGradient(x, y, x + 15, y);
    gr.addColorStop(0, '#8c96a1');
    gr.addColorStop(1, '#5d6670');
    g.fillStyle = gr;
    g.fillRect(x, y, 15, 26);
    g.strokeStyle = 'rgba(0,0,0,.35)';
    g.lineWidth = 0.6;
    for (let j = 1; j < 6; j++) {
      g.beginPath();
      g.moveTo(x, y + j * 4.3);
      g.lineTo(x + 15, y + j * 4.3);
      g.stroke();
    }
  }
  // Engine nozzles
  for (const [m, j] of NOZZLES) {
    const [bx, y] = P(m, j);
    const x = bx - 4;
    g.beginPath();
    g.moveTo(x + 6, y - 8);
    g.lineTo(x - 16, y - 13);
    g.lineTo(x - 16, y + 13);
    g.lineTo(x + 6, y + 8);
    g.closePath();
    const gr = g.createLinearGradient(0, y - 13, 0, y + 13);
    gr.addColorStop(0, '#4a525b');
    gr.addColorStop(0.5, '#9aa3ad');
    gr.addColorStop(1, '#3a4048');
    g.fillStyle = gr;
    g.fill();
    g.strokeStyle = '#1b1f24';
    g.lineWidth = 1;
    g.stroke();
  }
  // Sensor dish
  {
    const [x, y] = P(116.5, 6.2);
    g.fillStyle = '#4a525b';
    g.fillRect(x - 2, y + 6, 4, P(0, 8)[1] - y - 6);
    g.beginPath();
    g.arc(x, y, 10, 0, 7);
    const gr = g.createRadialGradient(x - 3, y - 3, 1, x, y, 10);
    gr.addColorStop(0, '#e5ebf0');
    gr.addColorStop(1, '#7d8792');
    g.fillStyle = gr;
    g.fill();
    g.strokeStyle = '#1b1f24';
    g.lineWidth = 1;
    g.stroke();
    g.beginPath();
    g.arc(x, y, 2, 0, 7);
    g.fillStyle = '#3a4048';
    g.fill();
  }
  // Gun turret
  {
    const [x, y] = P(33, 24.7);
    g.save();
    g.translate(x, y);
    g.rotate(0.5);
    g.fillStyle = '#585f67';
    g.fillRect(0, -2.5, 26, 5);
    g.fillStyle = '#2a2f35';
    g.fillRect(22, -3, 5, 6);
    g.restore();
    g.beginPath();
    g.arc(x, y, 9, 0, 7);
    g.fillStyle = '#6b737b';
    g.fill();
    g.strokeStyle = '#1b1f24';
    g.lineWidth = 1.2;
    g.stroke();
    g.beginPath();
    g.arc(x, y, 4, 0, 7);
    g.fillStyle = '#3a1f1f';
    g.fill();
  }
  asteroid(g, ...P(52, 30.3), 18, '#8c99a8', 3);
  asteroid(g, ...P(80, 29.2), 8, '#7d746a', 9);
  asteroid(g, ...P(116, 26), 6, '#6e6a66', 12);
  asteroid(g, ...P(98, 1.8), 7, '#7b7670', 21);

  // Shadows
  g.save();
  g.shadowColor = 'rgba(0,0,0,.85)';
  g.shadowBlur = 26;
  g.shadowOffsetX = 8;
  g.shadowOffsetY = 10;
  g.fillStyle = '#111';
  for (const k in POLYW) {
    g.beginPath();
    POLYW[k].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  }
  g.restore();

  // Floors made of triangular plates
  const fr = rng(42);
  for (const k in info) {
    for (const [c, r] of info[k].cells) {
      const col = shade(FLOOR[k] ?? '#2a2a2a', (fr() - 0.5) * 0.06);
      triPath(g, c, r);
      g.fillStyle = col;
      g.fill();
      g.strokeStyle = col;
      g.lineWidth = 0.7;
      g.stroke();
      triPath(g, c, r, 0.8);
      g.strokeStyle = 'rgba(255,255,255,.05)';
      g.lineWidth = 0.6;
      g.stroke();
      if (k === 'c' || k === 'H' || k === 'E') {
        triPath(g, c, r, 0.42);
        g.strokeStyle = 'rgba(0,0,0,.2)';
        g.lineWidth = 0.5;
        g.stroke();
      }
    }
  }
  // Hangar marking
  {
    const [x0, y0] = P(40, 24), [x1, y1] = P(62, 26.6);
    g.save();
    g.beginPath();
    g.rect(x0, y0, x1 - x0, y1 - y0);
    g.clip();
    g.strokeStyle = 'rgba(224,177,58,.22)';
    g.lineWidth = 3;
    for (let x = x0 - 40; x < x1 + 40; x += 10) {
      g.beginPath();
      g.moveTo(x, y1);
      g.lineTo(x + 34, y0);
      g.stroke();
    }
    g.restore();
    g.strokeStyle = 'rgba(224,177,58,.5)';
    g.lineWidth = 0.8;
    g.strokeRect(x0, y0, x1 - x0, y1 - y0);
  }

  // Reactor
  {
    const [x, y] = CORE;
    for (const [m, j] of [[31, 6], [45, 6], [27, 12.6], [49, 12.6]] as [number, number][]) {
      const p = P(m, j);
      pipe(g, [p, [x, y]], '#56707c', 2.2);
      tank(g, p[0], p[1], 4.5, '#9fb4c0', '#44535c');
    }
    g.beginPath();
    g.arc(x, y, 19, 0, 7);
    g.fillStyle = '#3d454d';
    g.fill();
    g.strokeStyle = '#1d2126';
    g.lineWidth = 1;
    g.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.beginPath();
      g.moveTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14);
      g.lineTo(x + Math.cos(a) * 18.5, y + Math.sin(a) * 18.5);
      g.strokeStyle = '#596470';
      g.lineWidth = 1.2;
      g.stroke();
    }
    g.beginPath();
    g.arc(x, y, 13, 0, 7);
    g.fillStyle = '#15202a';
    g.fill();
    const [cx, cy] = P(33, 13.4);
    console_(g, cx, cy, 14, 6, '#4fd1ff');
    chair(g, cx, cy - 7, Math.PI);
  }
  // Engine room
  {
    for (const [m, j] of NOZZLES) {
      const [x0, y] = P(m - 1, j), [x1] = P(m + 11, j);
      rr(g, x0, y - 7, x1 - x0, 14, 6);
      const gr = g.createLinearGradient(0, y - 7, 0, y + 7);
      gr.addColorStop(0, '#5d666f');
      gr.addColorStop(0.5, '#a3acb5');
      gr.addColorStop(1, '#4a525a');
      g.fillStyle = gr;
      g.fill();
      g.strokeStyle = '#1d2126';
      g.lineWidth = 0.8;
      g.stroke();
      for (let i = 1; i < 5; i++) {
        const xx = x0 + ((x1 - x0) * i) / 5;
        g.beginPath();
        g.moveTo(xx, y - 7);
        g.lineTo(xx, y + 7);
        g.strokeStyle = 'rgba(0,0,0,.3)';
        g.lineWidth = 0.7;
        g.stroke();
      }
    }
    console_(g, ...P(22.5, 10.2), 6, 12, '#ff8a3d');
    console_(g, ...P(22.5, 19.8), 6, 12, '#ff8a3d');
    crate(g, ...P(19, 12.4), 6, '#6b5a3a');
    crate(g, ...P(19, 17.6), 6, '#6b5a3a');
  }
  // Bridge: consoles follow the slanted bow windows
  {
    for (const j of [10, 12, 18, 20]) {
      const top = j < 15;
      const m = top ? 131 + (j - 8) - 2.6 : 138 - (j - 15) - 2.6;
      const a = top ? Math.PI / 6 : -Math.PI / 6;
      const [x, y] = P(m, j);
      console_(g, x, y, 6, 12, '#7fd8ff', a);
      chair(g, x - 7, y, -Math.PI / 2);
    }
    const [hx, hy] = HOLO;
    g.beginPath();
    g.arc(hx, hy, 8, 0, 7);
    g.fillStyle = '#3a434d';
    g.fill();
    g.strokeStyle = '#1d2126';
    g.lineWidth = 0.7;
    g.stroke();
    g.beginPath();
    g.arc(hx, hy, 5.5, 0, 7);
    g.fillStyle = 'rgba(127,216,255,.25)';
    g.fill();
    chair(g, ...P(134.6, 15), Math.PI / 2);
  }
  // Sensor room
  {
    for (let i = 0; i < 4; i++) {
      const [x, y] = P(112 + i * 2.6, 9.2);
      rr(g, x - 4, y - 3, 8, 7, 1);
      g.fillStyle = '#2a3038';
      g.fill();
      g.strokeStyle = '#1d2126';
      g.lineWidth = 0.6;
      g.stroke();
      for (let j = 0; j < 3; j++) {
        g.fillStyle = j % 2 ? '#7fb8ff' : '#5fe08a';
        g.fillRect(x - 2.5 + j * 2.2, y - 1.5, 1.2, 1.2);
      }
    }
    const [x, y] = RADAR;
    g.beginPath();
    g.arc(x, y, 12, 0, 7);
    g.fillStyle = '#16202b';
    g.fill();
    g.strokeStyle = '#4c6276';
    g.lineWidth = 1;
    g.stroke();
    for (const rad of [4, 8]) {
      g.beginPath();
      g.arc(x, y, rad, 0, 7);
      g.strokeStyle = 'rgba(127,184,255,.3)';
      g.lineWidth = 0.5;
      g.stroke();
    }
    const [cx, cy] = P(109, 13.3);
    console_(g, cx, cy, 12, 6, '#7fb8ff');
    chair(g, cx, cy - 7, Math.PI);
  }
  // Crew quarters
  {
    const cols = ['#55688a', '#6a5588', '#55887a', '#886a55', '#6a7a55'];
    for (let i = 0; i < 5; i++) bed(g, ...P(92 + i * 4, 6.8), cols[i]);
    const [tx, ty] = P(101, 10);
    rr(g, tx - 12, ty - 4, 24, 9, 2);
    g.fillStyle = '#5a4b3d';
    g.fill();
    g.strokeStyle = '#1d2126';
    g.lineWidth = 0.6;
    g.stroke();
    for (let i = -1; i <= 1; i++) {
      chair(g, tx + i * 8, ty - 8, 0);
      chair(g, tx + i * 8, ty + 9, Math.PI);
    }
    for (let i = 0; i < 4; i++) {
      const [x, y] = P(98.2 + i * 1.2, 13.2);
      g.fillStyle = '#4a525b';
      g.fillRect(x - 2.5, y - 2.5, 5, 5);
      g.strokeStyle = '#1d2126';
      g.strokeRect(x - 2.5, y - 2.5, 5, 5);
    }
  }
  // Sickbay
  {
    for (let i = 0; i < 3; i++) {
      const [x, y] = P(91 + i * 4, 21);
      bed(g, x, y, '#9cc7d8');
      g.fillStyle = '#ff5d5d';
      g.fillRect(x - 1, y + 2, 2, 6);
      g.fillRect(x - 3, y + 4, 6, 2);
    }
    const [x, y] = P(95, 18);
    g.beginPath();
    g.arc(x, y, 8, 0, 7);
    g.strokeStyle = 'rgba(157,245,201,.6)';
    g.lineWidth = 2;
    g.stroke();
    rr(g, x - 3, y - 6, 6, 12, 2);
    g.fillStyle = '#dfe4ea';
    g.fill();
  }
  // Laboratory
  {
    for (const [m0, m1, j] of [[102, 116, 17.3], [104, 116, 19.8]] as [number, number, number][]) {
      const [x0, x1, y] = bench(g, m0, m1, j, '#d5dbe1');
      for (let i = 0; i * 9.5 < x1 - x0 - 6; i++) {
        g.beginPath();
        g.arc(x0 + 5 + i * 9.5, y, 1.8, 0, 7);
        g.fillStyle = ['#b48cff', '#5fe08a', '#7fd8ff', '#ffd34d'][i % 4];
        g.fill();
      }
    }
    const [sx, sy] = SPHERE;
    g.beginPath();
    g.arc(sx, sy, 10, 0, 7);
    g.fillStyle = '#3a3550';
    g.fill();
    g.strokeStyle = '#1d2126';
    g.stroke();
    console_(g, ...P(113, 21.3), 12, 5, '#b48cff');
  }
  // Weapons
  {
    crate(g, ...P(25.5, 17.4), 7, '#5b3a3a');
    crate(g, ...P(25.5, 18.6), 7, '#5b3a3a');
    crate(g, ...P(27.6, 17.4), 7, '#5b3a3a');
    const [cx, cy] = P(37, 19.5);
    console_(g, cx, cy, 12, 6, '#ff5d5d');
    chair(g, cx, cy - 7, 0);
    const [x, y] = P(33, 22.3);
    g.beginPath();
    g.arc(x, y, 7, 0, 7);
    g.fillStyle = '#4a5058';
    g.fill();
    g.strokeStyle = '#1d2126';
    g.stroke();
  }
  // Algae center
  {
    pipe(g, [P(67, 9.3), P(93, 9.3)], '#56707c', 2);
    for (const m of [74.5, 78.5, 82.5, 86.5]) pipe(g, [P(m, 7), P(m, 11.6)], '#56707c', 1.4);
    for (const [x, y] of ALGAE) tank(g, x, y, 8, '#7dff9e', '#145a2c');
  }
  // Food (hydroponics): beds get shorter toward the narrow end
  {
    const fr2 = rng(5);
    for (const [m0, m1, j] of [[60, 88, 17.2], [62, 86, 19.2], [64, 84, 21.2], [66, 82, 23.2]] as [number, number, number][]) {
      const [x0, x1, y] = bench(g, m0, m1, j, '#3b2f26');
      for (let x = x0 + 3; x < x1 - 2; x += 4.2) {
        g.beginPath();
        g.arc(x + fr2() * 0.8, y + (fr2() - 0.5) * 2, 1.7 + fr2() * 0.8, 0, 7);
        g.fillStyle = fr2() < 0.15 ? '#e8d36a' : shade('#4fae4a', (fr2() - 0.5) * 0.4);
        g.fill();
      }
    }
  }
  // Ice processing / hangar
  {
    tank(g, ...P(48.5, 17.6), 6.5, '#c8ecff', '#2b6c94');
    tank(g, ...P(52.5, 17.6), 6.5, '#c8ecff', '#2b6c94');
    const [mx, my] = P(56, 20.4);
    rr(g, mx - 12, my - 7, 24, 14, 2);
    g.fillStyle = '#5a6670';
    g.fill();
    g.strokeStyle = '#1d2126';
    g.lineWidth = 0.7;
    g.stroke();
    g.fillStyle = 'rgba(255,138,61,.6)';
    g.fillRect(mx - 8, my - 3, 16, 3);
    pipe(g, [P(52.5, 17.6), P(56, 17.6), P(56, 19.8)], '#56707c', 1.6);
    asteroid(g, ...P(48, 25.1), 8, '#bfe3f5', 33);
    asteroid(g, ...P(54.5, 25.6), 5, '#bfe3f5', 34);
    g.strokeStyle = '#e0b13a';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(...P(42, 22));
    g.lineTo(...P(48, 22));
    g.lineTo(...P(48, 24));
    g.stroke();
    crate(g, ...P(44, 20.5), 6, '#3f5c6e');
  }
  // Recycling
  {
    tank(g, ...P(53.5, 8.6), 6, '#d6c98a', '#5a4f22');
    tank(g, ...P(64.5, 8.6), 6, '#d6c98a', '#5a4f22');
    const [x0, y] = P(54, 11), [x1] = P(64, 11);
    rr(g, x0, y - 3.5, x1 - x0, 7, 1);
    g.fillStyle = '#2b2f34';
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,.12)';
    g.lineWidth = 1;
    for (let x = x0; x < x1; x += 4) {
      g.beginPath();
      g.moveTo(x, y - 3.5);
      g.lineTo(x + 3, y + 3.5);
      g.stroke();
    }
    g.restore();
    for (const m of [56.5, 59, 61.5]) crate(g, ...P(m, 13.1), 6, '#5a5a44');
  }
  // Light strips in the corridor
  for (let m = 24; m < 126; m += 4) {
    for (const j of [14.25, 15.75]) {
      const [x, y] = P(m, j);
      g.fillStyle = 'rgba(79,209,255,.35)';
      g.fillRect(x - 2, y - 0.6, 4, 1.2);
    }
  }

  // Walls, hull and doors
  const hullEdges: [Pt, Pt, string][] = [];
  for (const k in info) {
    for (const [c, r] of info[k].cells) {
      for (let e = 0; e < 3; e++) {
        const [c2, r2] = nb(c, r, e);
        const n = cell(c2, r2);
        const [a, b] = edgePts(c, r, e);
        if (n === null) hullEdges.push([a, b, k]);
        else if (n !== k && k < n && !doors.has(ek(c, r, e))) {
          g.beginPath();
          g.moveTo(...a);
          g.lineTo(...b);
          g.strokeStyle = '#1d2126';
          g.lineWidth = 3.4;
          g.stroke();
          g.strokeStyle = '#737c85';
          g.lineWidth = 2.2;
          g.stroke();
        }
      }
    }
  }
  for (const [w, col] of [[6.5, '#14181d'], [4.2, '#7d8690'], [1.2, '#a8b1ba']] as [number, string][]) {
    for (const [a, b] of hullEdges) {
      g.beginPath();
      g.moveTo(...a);
      g.lineTo(...b);
      g.strokeStyle = col;
      g.lineWidth = w;
      g.stroke();
    }
  }
  for (const [a, b, k] of hullEdges) {
    if (k !== 'B' || (a[0] + b[0]) / 2 < P(130, 0)[0]) continue;
    g.beginPath();
    g.moveTo(...a);
    g.lineTo(...b);
    g.strokeStyle = 'rgba(127,216,255,.85)';
    g.lineWidth = 2.4;
    g.stroke();
  }
  const drawDoor = (c: number, r: number, e: number, col: string): void => {
    const [a, b] = edgePts(c, r, e);
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1];
    g.beginPath();
    g.moveTo(mx - dx * 0.5, my - dy * 0.5);
    g.lineTo(mx + dx * 0.5, my + dy * 0.5);
    g.strokeStyle = '#1d2126';
    g.lineWidth = 4;
    g.stroke();
    g.beginPath();
    g.moveTo(mx - dx * 0.36, my - dy * 0.36);
    g.lineTo(mx + dx * 0.36, my + dy * 0.36);
    g.strokeStyle = col;
    g.lineWidth = 2.4;
    g.stroke();
    g.beginPath();
    g.moveTo(mx - dx * 0.04, my - dy * 0.04);
    g.lineTo(mx + dx * 0.04, my + dy * 0.04);
    g.strokeStyle = '#1d2126';
    g.lineWidth = 2.6;
    g.stroke();
  };
  for (const d of doors) {
    const [c, r, e] = d.split(',').map(Number);
    if (cell(c, r) === 'c') continue;
    drawDoor(c, r, e, '#e0b13a');
  }
  if (airlock) drawDoor(airlock[0], airlock[1], airlock[2], '#ff6a3d');
  return canvas;
}

/** The space background: stars, nebulae and a planet, drawn once per size (the mockup's makeBg). */
function buildBackground(W: number, H: number): HTMLCanvasElement {
  const bg = document.createElement('canvas');
  bg.width = Math.round(W * 1.3);
  bg.height = Math.round(H * 1.3);
  const bgx = bg.getContext('2d')!;
  const BW = bg.width, BH = bg.height;
  const gr = bgx.createLinearGradient(0, 0, BW, BH);
  gr.addColorStop(0, '#04060b');
  gr.addColorStop(1, '#070a12');
  bgx.fillStyle = gr;
  bgx.fillRect(0, 0, BW, BH);
  for (const [x, y, rad, col] of [[0.2, 0.25, 0.45, '60,40,110'], [0.75, 0.15, 0.35, '20,80,110'], [0.55, 0.7, 0.4, '90,40,70']] as const) {
    const n = bgx.createRadialGradient(BW * x, BH * y, 0, BW * x, BH * y, BW * rad);
    n.addColorStop(0, `rgba(${col},.18)`);
    n.addColorStop(1, `rgba(${col},0)`);
    bgx.fillStyle = n;
    bgx.fillRect(0, 0, BW, BH);
  }
  const nr = rng(11);
  for (let i = 0; i < 1400; i++) {
    const x = nr() * BW, y = nr() * BH, s = nr() ** 3 * 1.6 + 0.3, a = 0.25 + nr() * 0.75, t = nr();
    bgx.fillStyle = t < 0.1 ? `rgba(255,210,170,${a})` : t < 0.2 ? `rgba(170,200,255,${a})` : `rgba(255,255,255,${a})`;
    bgx.fillRect(x, y, s, s);
  }
  const px = BW * 0.86, py = BH * 0.92, pr = Math.min(BW, BH) * 0.42;
  const atm = bgx.createRadialGradient(px, py, pr * 0.95, px, py, pr * 1.12);
  atm.addColorStop(0, 'rgba(255,190,130,.25)');
  atm.addColorStop(1, 'rgba(255,190,130,0)');
  bgx.fillStyle = atm;
  bgx.beginPath();
  bgx.arc(px, py, pr * 1.12, 0, 7);
  bgx.fill();
  bgx.save();
  bgx.beginPath();
  bgx.arc(px, py, pr, 0, 7);
  bgx.clip();
  bgx.fillStyle = '#8a5a3a';
  bgx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  const br = rng(17);
  for (let i = 0; i < 26; i++) {
    const y = py - pr + br() * pr * 2, h = pr * (0.02 + br() * 0.08);
    bgx.fillStyle = ['rgba(214,170,120,.45)', 'rgba(120,70,45,.45)', 'rgba(240,210,170,.3)', 'rgba(90,55,40,.4)'][i % 4];
    bgx.beginPath();
    bgx.ellipse(px, y, pr * 1.2, h, -0.18, 0, 7);
    bgx.fill();
  }
  const sh = bgx.createRadialGradient(px - pr * 0.55, py - pr * 0.55, pr * 0.1, px - pr * 0.2, py - pr * 0.2, pr * 1.35);
  sh.addColorStop(0, 'rgba(0,0,0,0)');
  sh.addColorStop(0.55, 'rgba(0,0,0,.25)');
  sh.addColorStop(1, 'rgba(0,0,0,.92)');
  bgx.fillStyle = sh;
  bgx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  bgx.restore();
  return bg;
}

// ---------- Crew ----------
interface Walker { n: string; col: string; c: number; r: number; pc: number; pr: number; t: number; route: [number, number][] }
const NAMES = ['Kaya', 'Juno', 'Mira', 'Tarek', 'Ilse', 'Bo', 'Nils', 'Ada', 'Rui'];
const HOME: Record<string, string> = { Kaya: 'B', Juno: 'B', Mira: 'S', Tarek: 'R', Ilse: 'M', Bo: 'H', Nils: 'E', Ada: 'L', Rui: 'A' };
const UNI = ['#e8eef4', '#e8eef4', '#7fb8ff', '#4fd1ff', '#9df5c9', '#8fd3ff', '#ff8a3d', '#b48cff', '#5fe08a'];

function makeCrew(): Walker[] {
  const cr = rng(99);
  return NAMES.map((n, i) => {
    const cells = info[HOME[n]].cells;
    const p = cells[Math.floor(cr() * cells.length)];
    return { n, col: UNI[i], c: p[0], r: p[1], pc: p[0], pr: p[1], t: 1, route: [] };
  });
}
function tickCrew(m: Walker, cr: () => number): void {
  if (m.route.length) {
    const n = m.route.shift()!;
    m.pc = m.c; m.pr = m.r; m.c = n[0]; m.r = n[1];
    return;
  }
  m.pc = m.c; m.pr = m.r;
  if (cr() < 0.025) {
    const keys = Object.keys(info);
    const k = keys[Math.floor(cr() * keys.length)];
    const cells = info[k].cells;
    m.route = path([m.c, m.r], cells[Math.floor(cr() * cells.length)]).slice(1);
    return;
  }
  if (cr() < 0.4) return;
  const opts: [number, number][] = [];
  for (let e = 0; e < 3; e++) {
    const n = canMove(m.c, m.r, e);
    if (n && cell(n[0], n[1]) === cell(m.c, m.r)) opts.push(n);
  }
  if (opts.length) {
    const n = opts[Math.floor(cr() * opts.length)];
    m.c = n[0]; m.r = n[1];
  }
}

/** Scene state for one run of the menu background. */
interface Scene {
  ship: HTMLCanvasElement;
  bg: HTMLCanvasElement | null;
  bgW: number;
  bgH: number;
  crew: Walker[];
  cr: () => number;
}

export function makeBackdrop(canvas: HTMLCanvasElement, reduceMotion: boolean): Backdrop {
  let scene: Scene | null = null;
  let raf = 0;
  let running = false;
  let lastDraw = 0;
  let t0 = 0;
  let time = 0;
  let lastFrame = 0;

  const ensureScene = (): Scene => {
    if (!scene) {
      scene = { ship: buildShipLayer(), bg: null, bgW: 0, bgH: 0, crew: makeCrew(), cr: rng(7) };
    }
    return scene;
  };

  const draw = (now: number, dt: number): void => {
    const sc = ensureScene();
    const dpr = canvas.width / window.innerWidth; // the canvas renders at BACKDROP_SCALE
    const W = window.innerWidth, H = window.innerHeight;
    if (!sc.bg || sc.bgW !== W || sc.bgH !== H) {
      sc.bg = buildBackground(W, H);
      sc.bgW = W;
      sc.bgH = H;
    }
    const ctx = canvas.getContext('2d')!;
    // Camera: fixed framing (ship at SHIP_FILL of the height, centred at 62 % of the width) plus the slow drift
    const phase = reduceMotion ? 0 : ((now - t0) / 1000) * ((2 * Math.PI) / DRIFT_PERIOD_S);
    const zoom = reduceMotion ? 1 : 1 + 0.025 * (1 - Math.cos(phase)); // 1.00 to 1.05
    const s = ((H * SHIP_FILL) / WORLD_H) * zoom;
    const dx = reduceMotion ? 0 : Math.sin(phase) * 0.02 * W;
    const dy = reduceMotion ? 0 : Math.sin(phase * 0.8 + 1.3) * 0.015 * H;
    const ox = W * 0.62 - (WORLD_W / 2) * s + dx;
    const oy = H / 2 - (WORLD_H / 2) * s + dy;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Stars move at 30 % of the ship's drift (parallax)
    ctx.drawImage(sc.bg!, -sc.bg!.width * 0.1 + (ox - W * 0.25) * 0.04 * 0.3 + dx * 0.3, -sc.bg!.height * 0.1 + (oy - H * 0.2) * 0.04 * 0.3 + dy * 0.3);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);

    const tm = reduceMotion ? 0 : time;
    // Engine plumes
    for (const [m, j] of NOZZLES) {
      const [bx, y] = P(m, j);
      const x = bx - 20;
      const fl = 0.85 + Math.sin(tm * 31 + j) * 0.08 + Math.sin(tm * 13) * 0.05;
      const gr = ctx.createLinearGradient(x, 0, x - 70 * fl, 0);
      gr.addColorStop(0, 'rgba(190,230,255,.95)');
      gr.addColorStop(0.15, 'rgba(120,170,255,.65)');
      gr.addColorStop(0.5, 'rgba(255,140,70,.25)');
      gr.addColorStop(1, 'rgba(255,120,60,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(x, y - 11);
      ctx.quadraticCurveTo(x - 40 * fl, y - 9, x - 72 * fl, y);
      ctx.quadraticCurveTo(x - 40 * fl, y + 9, x, y + 11);
      ctx.fill();
    }
    ctx.drawImage(sc.ship, 0, 0, WORLD_W, WORLD_H);

    // Reactor core glow and rings
    {
      const [x, y] = CORE;
      const p = 0.75 + Math.sin(tm * 2.2) * 0.15;
      const gr = ctx.createRadialGradient(x, y, 1, x, y, 26 * p);
      gr.addColorStop(0, 'rgba(230,255,255,1)');
      gr.addColorStop(0.25, 'rgba(79,209,255,.9)');
      gr.addColorStop(1, 'rgba(79,209,255,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x, y, 26 * p, 0, 7);
      ctx.fill();
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tm * 0.6);
      ctx.strokeStyle = 'rgba(200,245,255,.6)';
      ctx.lineWidth = 0.8;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(0, 0, 10, 4, (i * Math.PI) / 3, 0, 7);
        ctx.stroke();
      }
      ctx.restore();
    }
    // Radar sweep and its blinking lights
    {
      const [x, y] = RADAR;
      const gr = ctx.createConicGradient(tm * 1.6, x, y);
      gr.addColorStop(0, 'rgba(127,184,255,.55)');
      gr.addColorStop(0.12, 'rgba(127,184,255,0)');
      gr.addColorStop(1, 'rgba(127,184,255,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x, y, 11.5, 0, 7);
      ctx.fill();
      for (const [bx, by] of [[4, -6], [-7, 3], [6, 6]]) {
        ctx.fillStyle = `rgba(255,211,77,${0.5 + 0.5 * Math.sin(tm * 3 + bx)})`;
        ctx.fillRect(x + bx - 0.8, y + by - 0.8, 1.6, 1.6);
      }
    }
    // Algae bubbles
    ALGAE.forEach(([x, y], i) => {
      for (let b = 0; b < 3; b++) {
        const t = (tm * 0.5 + b / 3 + i * 0.17) % 1;
        ctx.beginPath();
        ctx.arc(x + Math.sin(b * 2 + i) * 3, y + 5 - t * 10, 0.8 + b * 0.3, 0, 7);
        ctx.fillStyle = `rgba(220,255,230,${0.7 * (1 - t)})`;
        ctx.fill();
      }
    });
    // Sphere glow and holo table
    {
      const [x, y] = SPHERE;
      const p = 0.6 + Math.sin(tm * 1.7) * 0.2;
      const gr = ctx.createRadialGradient(x, y, 1, x, y, 8);
      gr.addColorStop(0, `rgba(230,210,255,${p})`);
      gr.addColorStop(1, 'rgba(180,140,255,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, 7);
      ctx.fill();
    }
    {
      const [x, y] = HOLO;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-tm * 0.4);
      ctx.strokeStyle = 'rgba(127,216,255,.75)';
      ctx.lineWidth = 0.6;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 3.5, Math.sin(a) * 3.5, 0.7, 0, 7);
        ctx.stroke();
      }
      ctx.restore();
    }
    // Crew walk between triangles (the mockup's tickCrew)
    for (const m of sc.crew) {
      if (!reduceMotion) {
        m.t += dt * 2.2;
        if (m.t >= 1) { m.t = 0; tickCrew(m, sc.cr); }
      }
      const [x0, y0] = cen(m.pc, m.pr), [x1, y1] = cen(m.c, m.r);
      const x = x0 + (x1 - x0) * m.t, y = y0 + (y1 - y0) * m.t;
      ctx.beginPath();
      ctx.arc(x + 0.8, y + 1, 3.6, 0, 7);
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, 3.4, 0, 7);
      ctx.fillStyle = m.col;
      ctx.fill();
      ctx.strokeStyle = '#0d1116';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y - 0.4, 1.5, 0, 7);
      ctx.fillStyle = '#e9c7a6';
      ctx.fill();
    }
  };

  const loop = (now: number): void => {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    if (now - lastDraw < 1000 / MENU_FPS) return;
    const dt = Math.min(0.05, (now - (lastFrame || now)) / 1000);
    lastFrame = now;
    lastDraw = now;
    time += dt;
    draw(now, dt);
  };

  const resize = (): void => {
    canvas.width = Math.max(1, Math.round(window.innerWidth * BACKDROP_SCALE));
    canvas.height = Math.max(1, Math.round(window.innerHeight * BACKDROP_SCALE));
  };

  return {
    start(): void {
      if (running) return;
      resize();
      running = true;
      t0 = performance.now();
      lastFrame = 0;
      if (reduceMotion) draw(t0, 0); // one still frame, no drift, no walking crew
      else raf = requestAnimationFrame(loop);
    },
    stop(): void {
      running = false;
      cancelAnimationFrame(raf);
    },
    dispose(): void {
      this.stop();
      scene = null;
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}
