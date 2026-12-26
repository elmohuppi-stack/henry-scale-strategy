// Shapes for the paint tools (Indev 0.4). Pure functions, no DOM.
// A shape turns the drag start point `a` and the current pointer point `b` (world units) into:
//  - triangles (area shapes, freeform brush): keys "i,j,d"
//  - edges (line shapes): edge keys, see grid.ts
// How the result is applied depends on the tool:
//  - floor, cable, pipe, cut, repair: triangles are used directly; edges use both triangles beside them
//  - walls: edges are used directly; areas use their outline (boundary edges)

import { cellKey, edgeCells, edgeKey, edgeKeyOf, EDGE_INDICES, nearestLattice, neighbor, parseCell, parseEdge, pointToCell, straightLine, type Lattice, type Pt } from './grid';

export type ShapeKind =
  | 'brush' | 'free'
  | 'lshape' | 'parallel' | 'straight'
  | 'rect' | 'rectfix' | 'rounded' | 'grid' | 'invgrid' | 'checker'
  | 'circle' | 'ellfix' | 'arc';

export interface ShapeInfo { name: string; group: string; lines: boolean; fixed: boolean }

/** `brush` = freeform brush for floor-like tools, `free` = freeform line for wall tools. */
export const SHAPES: Record<ShapeKind, ShapeInfo> = {
  brush: { name: 'Freeform brush', group: 'Freeform', lines: false, fixed: false },
  free: { name: 'Freeform line', group: 'Freeform', lines: true, fixed: false },
  lshape: { name: 'L-shaped line', group: 'Lines', lines: true, fixed: false },
  parallel: { name: 'Parallel lines', group: 'Lines', lines: true, fixed: false },
  straight: { name: 'Straight line', group: 'Lines', lines: true, fixed: false },
  rect: { name: 'Rectangle', group: 'Rectangles', lines: false, fixed: false },
  rectfix: { name: 'Fixed-size rectangle', group: 'Rectangles', lines: false, fixed: true },
  rounded: { name: 'Rounded rectangle', group: 'Rectangles', lines: false, fixed: false },
  grid: { name: 'Grid', group: 'Rectangles', lines: false, fixed: false },
  invgrid: { name: 'Inverse grid', group: 'Rectangles', lines: false, fixed: false },
  checker: { name: 'Checkerboard', group: 'Rectangles', lines: false, fixed: false },
  circle: { name: 'Circle', group: 'Ellipses', lines: false, fixed: false },
  ellfix: { name: 'Fixed-size ellipse', group: 'Ellipses', lines: false, fixed: true },
  arc: { name: 'Arc', group: 'Ellipses', lines: false, fixed: false },
};

export const SHAPE_GROUPS = ['Freeform', 'Lines', 'Rectangles', 'Ellipses'];

export type BrushSize = 'mini' | 'regular' | 'large';
/** Mini = one triangle, Regular = one square (four triangles), Large = all triangles within one square of the pointer. */
export const BRUSH_SIZES: { id: BrushSize; label: string }[] = [
  { id: 'mini', label: 'Mini' },
  { id: 'regular', label: 'Regular' },
  { id: 'large', label: 'Large' },
];

export interface ShapeOpts {
  /** Corner radius of a rounded rectangle in squares, 0 = square corners */
  radius: number;
  /** Fixed size in squares */
  width: number;
  height: number;
  /** Period of grids and checkerboards in squares */
  spacing: number;
  /** Distance of parallel lines in squares */
  gap: number;
  /** Span of an arc in degrees */
  arcDeg: number;
  /** L-shaped line: true = horizontal segment first */
  horizontalFirst: boolean;
}

export const DEFAULT_OPTS: ShapeOpts = { radius: 1, width: 6, height: 4, spacing: 3, gap: 2, arcDeg: 180, horizontalFirst: true };

/** The four triangles of square (i, j). */
export function squareTriangles(i: number, j: number): string[] {
  return [0, 1, 2, 3].map((k) => cellKey(i, j, k));
}

/** Triangles of a brush stroke at point p. Mini is one triangle; Regular and Large paint whole squares. */
export function brushCells(p: Pt, size: BrushSize): string[] {
  const [i, j, d] = pointToCell(p[0], p[1]);
  if (size === 'mini') return [cellKey(i, j, d)];
  if (size === 'regular') return squareTriangles(i, j);
  const out: string[] = [];
  for (let jj = j - 2; jj <= j + 2; jj++) {
    for (let ii = i - 2; ii <= i + 2; ii++) {
      if (Math.hypot(ii + 0.5 - p[0], jj + 0.5 - p[1]) <= 1.5) out.push(...squareTriangles(ii, jj));
    }
  }
  return out;
}

type Box = [number, number, number, number];

function areaBox(kind: ShapeKind, a: Pt, b: Pt, o: ShapeOpts): Box {
  const [ax, ay] = a;
  if (kind === 'rectfix' || kind === 'ellfix') {
    return [ax - o.width / 2, ay - o.height / 2, ax + o.width / 2, ay + o.height / 2];
  }
  if (kind === 'circle' || kind === 'arc') {
    const R = Math.hypot(b[0] - ax, b[1] - ay);
    return [ax - R, ay - R, ax + R, ay + R];
  }
  return [Math.min(ax, b[0]), Math.min(ay, b[1]), Math.max(ax, b[0]), Math.max(ay, b[1])];
}

/** Distance from a rounded rectangle's corner circles: true if (x, y) lies inside. */
function inRounded(x: number, y: number, x0: number, y0: number, x1: number, y1: number, r: number): boolean {
  if (r <= 0) return true;
  const px = Math.min(Math.max(x, x0 + r), x1 - r);
  const py = Math.min(Math.max(y, y0 + r), y1 - r);
  return Math.hypot(x - px, y - py) <= r + 1e-9;
}

/** Grid lines: one triangle column/row every `s` squares, counted from the corner of the box. */
function onGrid(x: number, y: number, x0: number, y0: number, s: number): boolean {
  return Math.floor(x - x0) % s === 0 || Math.floor(y - y0) % s === 0;
}

/** Triangles inside an area shape. Whole squares: each square is tested by its centre and all four triangles are taken. */
export function areaCells(kind: ShapeKind, a: Pt, b: Pt, o: ShapeOpts): string[] {
  const [x0, y0, x1, y1] = areaBox(kind, a, b, o);
  const R = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const s = kind === 'checker' ? Math.max(1, Math.round(o.spacing)) : Math.max(2, Math.round(o.spacing));
  const r = Math.min(o.radius, (x1 - x0) / 2, (y1 - y0) / 2);
  const arcSpan = (o.arcDeg * Math.PI) / 180;
  const th0 = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const out: string[] = [];
  for (let j = Math.floor(y0) - 1; j <= Math.ceil(y1); j++) {
    for (let i = Math.floor(x0) - 1; i <= Math.ceil(x1); i++) {
      const x = i + 0.5, y = j + 0.5;
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      let ok: boolean;
      switch (kind) {
        case 'rounded': ok = inRounded(x, y, x0, y0, x1, y1, r); break;
        case 'grid': ok = onGrid(x, y, x0, y0, s); break;
        case 'invgrid': ok = !onGrid(x, y, x0, y0, s); break;
        case 'checker': ok = (Math.floor((x - x0) / s) + Math.floor((y - y0) / s)) % 2 === 0; break;
        case 'circle': ok = Math.hypot(x - a[0], y - a[1]) <= R; break;
        case 'ellfix': ok = ((x - a[0]) / (o.width / 2)) ** 2 + ((y - a[1]) / (o.height / 2)) ** 2 <= 1; break;
        case 'arc': {
          const dist = Math.hypot(x - a[0], y - a[1]);
          let rel = Math.atan2(y - a[1], x - a[0]) - th0;
          rel = ((rel % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          ok = Math.abs(dist - R) <= 0.5 && rel <= arcSpan + 1e-9;
          break;
        }
        default: ok = true; // rect, rectfix
      }
      if (ok) out.push(...squareTriangles(i, j));
    }
  }
  return out;
}

/** Lattice point at a whole-square corner nearest to p. */
function cornerNear(p: Pt): Lattice {
  return [2 * Math.round(p[0]), 2 * Math.round(p[1])];
}

/** Axis-aligned steps from p to q (horizontal first if `horizontalFirst` is not used here: x first, then y). */
function axisSteps(p: Lattice, q: Lattice): string[] {
  const out: string[] = [];
  let c = p;
  while (c[0] !== q[0]) {
    const n: Lattice = [c[0] + Math.sign(q[0] - c[0]) * 2, c[1]];
    out.push(edgeKeyOf(c, n));
    c = n;
  }
  while (c[1] !== q[1]) {
    const n: Lattice = [c[0], c[1] + Math.sign(q[1] - c[1]) * 2];
    out.push(edgeKeyOf(c, n));
    c = n;
  }
  return out;
}

/** Edges of a line shape from a to b. */
export function lineEdges(kind: ShapeKind, a: Pt, b: Pt, o: ShapeOpts): string[] {
  if (kind === 'lshape') {
    const ca = cornerNear(a), cb = cornerNear(b);
    const corner: Lattice = o.horizontalFirst ? [cb[0], ca[1]] : [ca[0], cb[1]];
    return [...axisSteps(ca, corner), ...axisSteps(corner, cb)];
  }
  if (kind === 'parallel') {
    const base = straightLine(nearestLattice(a[0], a[1]), b[0], b[1]).edges;
    if (!base.length) return [];
    // Direction of the line (sorted endpoints keep a consistent sign along one straight line)
    const [p0, p1] = parseEdge(base[0]);
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    const ox = -dy * o.gap, oy = dx * o.gap;
    const shifted = base.map((e) => {
      const [p, q] = parseEdge(e);
      return edgeKeyOf([p[0] + ox, p[1] + oy], [q[0] + ox, q[1] + oy]);
    });
    return [...base, ...shifted];
  }
  // straight (and wall freeform does not use this function)
  return straightLine(nearestLattice(a[0], a[1]), b[0], b[1]).edges;
}

/** Target of a shape: triangles for areas, edges for lines. */
export interface ShapeTarget { cells?: string[]; edges?: string[] }

export function shapeTarget(kind: ShapeKind, a: Pt, b: Pt, o: ShapeOpts): ShapeTarget {
  return SHAPES[kind].lines ? { edges: lineEdges(kind, a, b, o) } : { cells: areaCells(kind, a, b, o) };
}

/** Whole squares beside each edge: every triangle of the squares that touch the edge (same rule as area shapes). */
export function edgesToCells(edges: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const e of edges) for (const [i, j] of edgeCells(e)) for (const k of squareTriangles(i, j)) out.add(k);
  return [...out];
}

/** Edges between the given triangles and their neighbors that are not in the set: the outline. */
export function boundaryEdges(cells: Iterable<string>): string[] {
  const set = new Set(cells);
  const out = new Set<string>();
  for (const k of set) {
    const [i, j, d] = parseCell(k);
    for (const e of EDGE_INDICES) {
      if (!set.has(cellKey(...neighbor(i, j, d, e)))) out.add(edgeKey(i, j, d, e));
    }
  }
  return [...out];
}
