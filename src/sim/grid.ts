// Triangle grid: math without browser dependencies.
//
// World coordinates: edge length of a triangle = 1.
// Cell (c, r): row r, column c in half steps. (c + r) even → point up.
// Lattice point (m, j): corner, world = (m / 2, j * TH). Valid when m + j is odd.
// Edge: segment between two adjacent lattice points, key "m1,j1;m2,j2" (sorted).

export const TH = Math.sqrt(3) / 2; // row height
export const FIELD_AREA_M2 = (Math.sqrt(3) / 4) * 1.4 * 1.4; // for 1.4 m edge length

export type Cell = readonly [c: number, r: number];
export type Pt = readonly [x: number, y: number];
export type Lattice = readonly [m: number, j: number];
/** Edge index: 0 = left (diagonal), 1 = right (diagonal), 2 = horizontal */
export type EdgeIndex = 0 | 1 | 2;
export const EDGE_INDICES: readonly EdgeIndex[] = [0, 1, 2];

export const isUp = (c: number, r: number): boolean => ((c + r) & 1) === 0;
export const cellKey = (c: number, r: number): string => `${c},${r}`;

export function parseCell(key: string): Cell {
  const i = key.indexOf(',');
  return [Number(key.slice(0, i)), Number(key.slice(i + 1))];
}

export function cellLattice(c: number, r: number): [Lattice, Lattice, Lattice] {
  return isUp(c, r)
    ? [[c, r + 1], [c + 1, r], [c + 2, r + 1]]
    : [[c, r], [c + 2, r], [c + 1, r + 1]];
}

export const latticeToWorld = ([m, j]: Lattice): Pt => [m * 0.5, j * TH];
export const isLatticePoint = ([m, j]: Lattice): boolean => ((m + j) & 1) === 1;

export function cellCorners(c: number, r: number): Pt[] {
  return cellLattice(c, r).map(latticeToWorld);
}

export function centroid(c: number, r: number): Pt {
  return [c * 0.5 + 0.5, r * TH + (isUp(c, r) ? (2 * TH) / 3 : TH / 3)];
}

export function neighbor(c: number, r: number, e: EdgeIndex): Cell {
  if (e === 0) return [c - 1, r];
  if (e === 1) return [c + 1, r];
  return isUp(c, r) ? [c, r + 1] : [c, r - 1];
}

export function edgeLattice(c: number, r: number, e: EdgeIndex): [Lattice, Lattice] {
  const [a, b, d] = cellLattice(c, r);
  if (isUp(c, r)) return e === 0 ? [a, b] : e === 1 ? [b, d] : [a, d];
  return e === 0 ? [a, d] : e === 1 ? [d, b] : [a, b];
}

export function edgeKeyOf(p: Lattice, q: Lattice): string {
  const [a, b] = p[0] < q[0] || (p[0] === q[0] && p[1] < q[1]) ? [p, q] : [q, p];
  return `${a[0]},${a[1]};${b[0]},${b[1]}`;
}

export const edgeKey = (c: number, r: number, e: EdgeIndex): string => edgeKeyOf(...edgeLattice(c, r, e));

export function cellEdges(c: number, r: number): [string, string, string] {
  return [edgeKey(c, r, 0), edgeKey(c, r, 1), edgeKey(c, r, 2)];
}

export function parseEdge(key: string): [Lattice, Lattice] {
  const [p, q] = key.split(';');
  const a = p.split(',').map(Number);
  const b = q.split(',').map(Number);
  return [[a[0], a[1]], [b[0], b[1]]];
}

/** The two cells on either side of an edge (left/right or above/below). */
export function edgeCells(key: string): [Cell, Cell] {
  const [[m1, j1], [m2, j2]] = parseEdge(key);
  if (j1 === j2) return [[m1, j1 - 1], [m1, j1]];
  const m = Math.min(m1, m2);
  const j = Math.min(j1, j2);
  return [[m - 1, j], [m, j]];
}

export function edgeWorld(key: string): [Pt, Pt] {
  const [a, b] = parseEdge(key);
  return [latticeToWorld(a), latticeToWorld(b)];
}

function cross(a: Pt, b: Pt, p: Pt): number {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

export function pointInCell(x: number, y: number, c: number, r: number): boolean {
  const [a, b, d] = cellCorners(c, r);
  const p: Pt = [x, y];
  const s1 = cross(a, b, p), s2 = cross(b, d, p), s3 = cross(d, a, p);
  const neg = s1 < 0 || s2 < 0 || s3 < 0;
  const pos = s1 > 0 || s2 > 0 || s3 > 0;
  return !(neg && pos);
}

export function pointToCell(x: number, y: number): Cell {
  const r = Math.floor(y / TH);
  const k = Math.floor(x / 0.5);
  for (const c of [k, k - 1]) if (pointInCell(x, y, c, r)) return [c, r];
  return [k, r];
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function nearestEdge(x: number, y: number): string {
  const [c, r] = pointToCell(x, y);
  let best = edgeKey(c, r, 0);
  let bestD = Infinity;
  for (const e of EDGE_INDICES) {
    const k = edgeKey(c, r, e);
    const [a, b] = edgeWorld(k);
    const d = distToSegment([x, y], a, b);
    if (d < bestD) { bestD = d; best = k; }
  }
  return best;
}

export function nearestLattice(x: number, y: number): Lattice {
  const j0 = Math.round(y / TH);
  let best: Lattice = [0, 1];
  let bestD = Infinity;
  for (let j = j0 - 1; j <= j0 + 1; j++) {
    const m0 = Math.round(2 * x);
    for (let m = m0 - 1; m <= m0 + 1; m++) {
      if (!isLatticePoint([m, j])) continue;
      const [px, py] = latticeToWorld([m, j]);
      const d = Math.hypot(px - x, py - y);
      if (d < bestD) { bestD = d; best = [m, j]; }
    }
  }
  return best;
}

/** The six lattice directions; one step = one edge of length 1. */
export const LATTICE_DIRS: readonly Lattice[] = [[2, 0], [1, 1], [-1, 1], [-2, 0], [-1, -1], [1, -1]];

/**
 * Straight line from lattice point `start` toward the target point (world),
 * snapped to the nearest of the six lattice directions. Returns the edge keys.
 */
export function straightLine(start: Lattice, toX: number, toY: number): { edges: string[]; end: Lattice } {
  const [sx, sy] = latticeToWorld(start);
  const vx = toX - sx, vy = toY - sy;
  let bestDir: Lattice = LATTICE_DIRS[0];
  let bestProj = -Infinity;
  for (const d of LATTICE_DIRS) {
    const [dx, dy] = latticeToWorld(d); // length 1
    const proj = vx * dx + vy * dy;
    if (proj > bestProj) { bestProj = proj; bestDir = d; }
  }
  const n = Math.max(0, Math.round(bestProj));
  const edges: string[] = [];
  let p: Lattice = start;
  for (let i = 0; i < n; i++) {
    const q: Lattice = [p[0] + bestDir[0], p[1] + bestDir[1]];
    edges.push(edgeKeyOf(p, q));
    p = q;
  }
  return { edges, end: p };
}

/** All cells whose center lies inside the polygon (lattice points). */
export function cellsInPolygon(poly: readonly Lattice[]): Cell[] {
  const pts = poly.map(latticeToWorld);
  const ms = poly.map((p) => p[0]);
  const js = poly.map((p) => p[1]);
  const out: Cell[] = [];
  for (let r = Math.min(...js) - 1; r <= Math.max(...js); r++) {
    for (let c = Math.min(...ms) - 2; c <= Math.max(...ms); c++) {
      const [x, y] = centroid(c, r);
      if (pointInPolygon(x, y, pts)) out.push([c, r]);
    }
  }
  return out;
}

export function pointInPolygon(x: number, y: number, pts: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
