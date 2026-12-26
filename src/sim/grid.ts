// Square grid, each square split into four right isosceles triangles by its diagonals.
//
// Square (i, j) has corners C0 = (i, j), C1 = (i+1, j), C2 = (i+1, j+1), C3 = (i, j+1)
// and a center at (i+0.5, j+0.5). Its four triangles are indexed d = 0 (bottom),
// 1 (right), 2 (top), 3 (left). Triangle d has the center as its right-angle corner,
// the half-diagonals to C_d and C_(d+1) as legs, and the square side C_d–C_(d+1) as hypotenuse.
// A triangle is one floor cell.
//
// Lattice points use half units: world = (X / 2, Y / 2). Corners have X and Y even,
// centers have X and Y odd. Edges connect two lattice points:
//  - side edges (axis-aligned, length 1), corner to corner
//  - half-diagonal edges (length √2/2), corner to center
// Edge key: "X1,Y1;X2,Y2" with the two points sorted.

export const FIELD_AREA_M2 = (1.4 * 1.4) / 4; // one triangle of a square with 1.4 m sides

export type Cell = readonly [i: number, j: number, d: number];
export type Pt = readonly [x: number, y: number];
export type Lattice = readonly [X: number, Y: number];
/** Edge index of a triangle: 0 = half-diagonal to C_d, 1 = half-diagonal to C_(d+1), 2 = square side */
export type EdgeIndex = 0 | 1 | 2;
export const EDGE_INDICES: readonly EdgeIndex[] = [0, 1, 2];

/** Corner offsets of a square in half units, counter-clockwise from bottom-left. */
const CORNER_OFFSETS: readonly Lattice[] = [[0, 0], [2, 0], [2, 2], [0, 2]];

export const cellKey = (i: number, j: number, d: number): string => `${i},${j},${d}`;

export function parseCell(key: string): Cell {
  const p = key.split(',').map(Number);
  return [p[0], p[1], p[2]];
}

/** Canonical key of the square that contains a triangle (its d = 0 triangle). Memoised: the path search calls it constantly. */
const anchorMemo = new Map<string, string>();
export function squareAnchor(key: string): string {
  let a = anchorMemo.get(key);
  if (a === undefined) {
    const [i, j] = parseCell(key);
    a = cellKey(i, j, 0);
    if (anchorMemo.size < 500000) anchorMemo.set(key, a);
  }
  return a;
}

/** World center of the square an anchor key belongs to. */
export function squareCenter(anchor: string): Pt {
  const [i, j] = parseCell(anchor);
  return [i + 0.5, j + 0.5];
}

export const squareCenterL = (i: number, j: number): Lattice => [2 * i + 1, 2 * j + 1];
export const squareCornerL = (i: number, j: number, k: number): Lattice => {
  const o = CORNER_OFFSETS[((k % 4) + 4) % 4];
  return [2 * i + o[0], 2 * j + o[1]];
};

/** The three lattice points of a triangle: [center, C_d, C_(d+1)]. */
export function cellLattice(i: number, j: number, d: number): [Lattice, Lattice, Lattice] {
  return [squareCenterL(i, j), squareCornerL(i, j, d), squareCornerL(i, j, d + 1)];
}

export const latticeToWorld = ([X, Y]: Lattice): Pt => [X / 2, Y / 2];
/** Valid lattice points: corners (both even) and centers (both odd). */
export const isLatticePoint = ([X, Y]: Lattice): boolean => ((X + Y) & 1) === 0;
export const isCenter = ([X, Y]: Lattice): boolean => (X & 1) === 1 && (Y & 1) === 1;

export function cellCorners(i: number, j: number, d: number): Pt[] {
  return cellLattice(i, j, d).map(latticeToWorld);
}

export function centroid(i: number, j: number, d: number): Pt {
  const p = cellCorners(i, j, d);
  return [(p[0][0] + p[1][0] + p[2][0]) / 3, (p[0][1] + p[1][1] + p[2][1]) / 3];
}

/** Triangle across edge `e` of triangle (i, j, d). */
export function neighbor(i: number, j: number, d: number, e: EdgeIndex): Cell {
  if (e === 0) return [i, j, (d + 3) % 4];
  if (e === 1) return [i, j, (d + 1) % 4];
  if (d === 0) return [i, j - 1, 2];
  if (d === 1) return [i + 1, j, 3];
  if (d === 2) return [i, j + 1, 0];
  return [i - 1, j, 1];
}

export function edgeLattice(i: number, j: number, d: number, e: EdgeIndex): [Lattice, Lattice] {
  const [c, a, b] = cellLattice(i, j, d);
  return e === 0 ? [c, a] : e === 1 ? [c, b] : [a, b];
}

export function edgeKeyOf(p: Lattice, q: Lattice): string {
  const [a, b] = p[0] < q[0] || (p[0] === q[0] && p[1] < q[1]) ? [p, q] : [q, p];
  return `${a[0]},${a[1]};${b[0]},${b[1]}`;
}

export const edgeKey = (i: number, j: number, d: number, e: EdgeIndex): string =>
  edgeKeyOf(...edgeLattice(i, j, d, e));

export function cellEdges(i: number, j: number, d: number): [string, string, string] {
  return [edgeKey(i, j, d, 0), edgeKey(i, j, d, 1), edgeKey(i, j, d, 2)];
}

export function parseEdge(key: string): [Lattice, Lattice] {
  const [p, q] = key.split(';');
  const a = p.split(',').map(Number);
  const b = q.split(',').map(Number);
  return [[a[0], a[1]], [b[0], b[1]]];
}

/** The two triangles on either side of an edge. */
export function edgeCells(key: string): [Cell, Cell] {
  const [p, q] = parseEdge(key);
  const cen = isCenter(p) ? p : isCenter(q) ? q : null;
  if (cen) {
    // Half-diagonal: both triangles lie in the same square
    const corner = cen === p ? q : p;
    const i = (cen[0] - 1) / 2, j = (cen[1] - 1) / 2;
    let k = 0;
    while (k < 4) {
      const c = squareCornerL(i, j, k);
      if (c[0] === corner[0] && c[1] === corner[1]) break;
      k++;
    }
    return [[i, j, k], [i, j, (k + 3) % 4]];
  }
  if (p[1] === q[1]) {
    // Horizontal side: triangle above (bottom of square j) and below (top of square j-1)
    const i = Math.min(p[0], q[0]) / 2, j = p[1] / 2;
    return [[i, j, 0], [i, j - 1, 2]];
  }
  // Vertical side: triangle right of the line (left side) and left of it (right side)
  const i = p[0] / 2, j = Math.min(p[1], q[1]) / 2;
  return [[i, j, 3], [i - 1, j, 1]];
}

export function edgeWorld(key: string): [Pt, Pt] {
  const [a, b] = parseEdge(key);
  return [latticeToWorld(a), latticeToWorld(b)];
}

function sideOf(p: Pt, a: Pt, b: Pt): number {
  return (p[0] - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (p[1] - b[1]);
}

function inTriangle(p: Pt, a: Pt, b: Pt, c: Pt): boolean {
  const d1 = sideOf(p, a, b), d2 = sideOf(p, b, c), d3 = sideOf(p, c, a);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

export function pointInCell(x: number, y: number, cell: Cell): boolean {
  const [i, j, d] = cell;
  const [a, b, c] = cellCorners(i, j, d);
  return inTriangle([x, y], a, b, c);
}

export function pointToCell(x: number, y: number): Cell {
  const i = Math.floor(x), j = Math.floor(y);
  for (let d = 0; d < 4; d++) if (pointInCell(x, y, [i, j, d])) return [i, j, d];
  return [i, j, 0];
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Nearest edge of the triangle under the point. */
export function nearestEdge(x: number, y: number): string {
  const [i, j, d] = pointToCell(x, y);
  let best = edgeKey(i, j, d, 0);
  let bestD = Infinity;
  for (const e of EDGE_INDICES) {
    const k = edgeKey(i, j, d, e);
    const [a, b] = edgeWorld(k);
    const dist = distToSegment([x, y], a, b);
    if (dist < bestD) { bestD = dist; best = k; }
  }
  return best;
}

export function nearestLattice(x: number, y: number): Lattice {
  const X0 = Math.round(2 * x), Y0 = Math.round(2 * y);
  let best: Lattice = [X0, Y0];
  let bestD = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const p: Lattice = [X0 + dx, Y0 + dy];
      if (!isLatticePoint(p)) continue;
      const [px, py] = latticeToWorld(p);
      const d = Math.hypot(px - x, py - y);
      if (d < bestD) { bestD = d; best = p; }
    }
  }
  return best;
}

/**
 * The eight straight directions, 45° apart, as lattice steps. Even indices are axis-aligned
 * (a square side, length 1); odd indices are diagonal (a half-diagonal, length √2/2).
 */
export const LATTICE_DIRS: readonly Lattice[] = [[2, 0], [1, 1], [0, 2], [-1, 1], [-2, 0], [-1, -1], [0, -2], [1, -1]];

/**
 * Straight line from lattice point `start` toward the target point (world), snapped to the
 * nearest of the eight directions. From a center only diagonal steps lead to valid edges.
 * Returns the edge keys.
 */
export function straightLine(start: Lattice, toX: number, toY: number): { edges: string[]; end: Lattice } {
  const [sx, sy] = latticeToWorld(start);
  const vx = toX - sx, vy = toY - sy;
  const fromCenter = isCenter(start);
  let bestDir: Lattice = LATTICE_DIRS[1];
  let bestDot = -Infinity;
  let bestLen = 1;
  LATTICE_DIRS.forEach((dir, idx) => {
    if (fromCenter && idx % 2 === 0) return;
    const [dx, dy] = latticeToWorld(dir);
    const len = Math.hypot(dx, dy);
    const dot = (vx * dx + vy * dy) / len;
    if (dot > bestDot) { bestDot = dot; bestDir = dir; bestLen = len; }
  });
  const n = Math.max(0, Math.round(bestDot / bestLen));
  const edges: string[] = [];
  let p: Lattice = start;
  for (let s = 0; s < n; s++) {
    const q: Lattice = [p[0] + bestDir[0], p[1] + bestDir[1]];
    edges.push(edgeKeyOf(p, q));
    p = q;
  }
  return { edges, end: p };
}

/** All triangles whose centroid lies inside the polygon (lattice points, half units). */
export function cellsInPolygon(poly: readonly Lattice[]): Cell[] {
  const pts = poly.map(latticeToWorld);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const out: Cell[] = [];
  for (let j = Math.floor(Math.min(...ys)) - 1; j <= Math.ceil(Math.max(...ys)); j++) {
    for (let i = Math.floor(Math.min(...xs)) - 1; i <= Math.ceil(Math.max(...xs)); i++) {
      for (let d = 0; d < 4; d++) {
        const [x, y] = centroid(i, j, d);
        if (pointInPolygon(x, y, pts)) out.push([i, j, d]);
      }
    }
  }
  return out;
}

/**
 * Whole squares of a polygon (overhaul step 5 prerequisite): a square belongs when at least two of its four
 * triangles lie inside (a diagonal cut splits a square into two triangles on each side, so it goes to the side with two).
 */
export function squaresInPolygon(poly: readonly Lattice[]): [number, number][] {
  const count = new Map<string, number>();
  const order: [number, number][] = [];
  for (const [i, j] of cellsInPolygon(poly)) {
    const k = squareKey(i, j);
    if (!count.has(k)) order.push([i, j]);
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  return order.filter(([i, j]) => (count.get(squareKey(i, j)) ?? 0) >= 2);
}

export function pointInPolygon(x: number, y: number, pts: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---------- Square units (square-grid overhaul, step 1) ----------
// A square is the simulation unit: 1 m per side, 1 m². Its four triangles are quarter sub-tiles (0.25 m²).
// These helpers work on square keys "i,j". They sit next to the triangle API and do not change it yet.

/** Square key "i,j" of a square. */
export const squareKey = (i: number, j: number): string => `${i},${j}`;

/** Parse a square key "i,j". */
export function parseSquare(key: string): [number, number] {
  const p = key.split(',').map(Number);
  return [p[0], p[1]];
}

/** The square a triangle belongs to, as a square key. */
export function squareOfCell(i: number, j: number, _d: number): string {
  return squareKey(i, j);
}

/** The four triangle sub-tiles of a square, d = 0..3. */
export function subTiles(i: number, j: number): Cell[] {
  return [[i, j, 0], [i, j, 1], [i, j, 2], [i, j, 3]];
}

/** The four neighbouring squares across the sides, in d order (bottom, right, top, left). */
export function squareNeighbors(i: number, j: number): [number, number][] {
  return [[i, j - 1], [i + 1, j], [i, j + 1], [i - 1, j]];
}

/** Area of one square in m² (1 m sides) and of one sub-tile. */
export const SQUARE_AREA_M2 = 1;
export const SUBTILE_AREA_M2 = 0.25;

/** Triangles that have lattice point p as one of their three points (a corner: up to 4 squares; a centre: 4 triangles). */
export function trianglesAt(p: Lattice): Cell[] {
  const si = Math.floor(p[0] / 2), sj = Math.floor(p[1] / 2);
  const out: Cell[] = [];
  for (let i = si - 1; i <= si + 1; i++) {
    for (let j = sj - 1; j <= sj + 1; j++) {
      for (let d = 0; d < 4; d++) {
        if (cellLattice(i, j, d).some(([X, Y]) => X === p[0] && Y === p[1])) out.push([i, j, d]);
      }
    }
  }
  return out;
}

const touchMemo = new Map<string, string[]>();
/** Every other triangle that shares at least one lattice point with triangle `key`, sorted. Cached. */
export function touching(key: string): string[] {
  let t = touchMemo.get(key);
  if (t === undefined) {
    const [i, j, d] = parseCell(key);
    const set = new Set<string>();
    for (const p of cellLattice(i, j, d)) {
      for (const c of trianglesAt(p)) {
        const k = cellKey(...c);
        if (k !== key) set.add(k);
      }
    }
    t = [...set].sort();
    touchMemo.set(key, t);
  }
  return t;
}

/** The triangles across the three edges of triangle `key` (two half-diagonals inside the square, one square side). */
export function edgeNeighbours(key: string): string[] {
  const [i, j, d] = parseCell(key);
  return EDGE_INDICES.map((e) => cellKey(...neighbor(i, j, d, e)));
}

/**
 * Leak points of an enclosure (triangle tiles, see docs/triangle-tiles-plan.md §3.3): lattice points touched both by a
 * floor triangle in `area` and by a space triangle (neither floor nor wall). Returns point key -> one floor triangle there.
 */
export function leakPoints(isFloor: (k: string) => boolean, isWall: (k: string) => boolean, area: Iterable<string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const k of area) {
    if (!isFloor(k)) continue;
    const [i, j, d] = parseCell(k);
    for (const p of cellLattice(i, j, d)) {
      const pk = `${p[0]},${p[1]}`;
      if (out.has(pk)) continue;
      const leaks = trianglesAt(p).some((c) => {
        const ck = cellKey(...c);
        return !isFloor(ck) && !isWall(ck);
      });
      if (leaks) out.set(pk, k);
    }
  }
  return out;
}

/**
 * The standard diagonal wall (triangle-tiles §3.3): the band between two parallel diagonals one square apart, `steps`
 * long. Each step is two half squares, one from each of two squares along the diagonal. `slope` '/' runs up-right
 * (squares (i0+t, j0+t+b), b = 0, 1), '\' runs down-right (squares (i0+t, j0-t-b)). Returns triangle keys.
 */
export function diagonalStrip(i0: number, j0: number, steps: number, slope: '/' | '\\'): string[] {
  const sign = slope === '/' ? 1 : -1;
  // Normal value of a point: y - x for '/', x + y for '\'. The band is the open range (c, c + 1).
  const value = (x: number, y: number) => (slope === '/' ? y - x : x + y);
  const c = slope === '/' ? j0 - i0 : i0 + j0;
  const out = new Set<string>();
  for (let t = 0; t < steps; t++) {
    for (let b = -1; b <= 1; b++) {
      const i = i0 + t;
      const j = j0 + sign * t + (slope === '/' ? b : -b);
      for (let d = 0; d < 4; d++) {
        const cx = i + 0.5, cy = j + 0.5;
        const ax = i + CORNER_OFFSETS[d][0] / 2, ay = j + CORNER_OFFSETS[d][1] / 2;
        const bx = i + CORNER_OFFSETS[(d + 1) % 4][0] / 2, by = j + CORNER_OFFSETS[(d + 1) % 4][1] / 2;
        const v = value((cx + ax + bx) / 3, (cy + ay + by) / 3);
        if (v > c + 1e-9 && v < c + 1 - 1e-9) out.add(cellKey(i, j, d));
      }
    }
  }
  return [...out];
}
