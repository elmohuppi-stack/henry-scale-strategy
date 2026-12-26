import { describe, expect, it } from 'vitest';
import { cellKey, edgeCells, parseEdge } from '../src/sim/grid';
import { areaCells, boundaryEdges, brushCells, DEFAULT_OPTS, edgesToCells, lineEdges, shapeTarget, type ShapeOpts } from '../src/sim/shapes';

const O: ShapeOpts = { ...DEFAULT_OPTS };
const ot = (o: Partial<ShapeOpts>): ShapeOpts => ({ ...O, ...o });

describe('brush sizes', () => {
  it('mini is one triangle, regular is one square, large is a radius of one square', () => {
    expect(brushCells([0.2, 0.1], 'mini')).toHaveLength(1);
    expect(brushCells([0.2, 0.1], 'regular')).toHaveLength(4);
    const large = brushCells([5.5, 5.5], 'large');
    expect(large.length).toBeGreaterThan(4);
    expect(large.length).toBeLessThan(40);
  });
});

describe('area shapes', () => {
  it('rectangle covers whole squares of its box', () => {
    // 4 × 2 squares = 32 triangles
    expect(areaCells('rect', [0, 0], [4, 2], O)).toHaveLength(32);
  });

  it('rounded rectangle with radius 0 is the plain rectangle', () => {
    const plain = areaCells('rect', [0, 0], [6, 6], O).sort();
    const r0 = areaCells('rounded', [0, 0], [6, 6], ot({ radius: 0 })).sort();
    expect(r0).toEqual(plain);
  });

  it('rounded rectangle cuts off the corners', () => {
    const plain = areaCells('rect', [0, 0], [8, 8], O).length;
    const rounded = areaCells('rounded', [0, 0], [8, 8], ot({ radius: 3 })).length;
    expect(rounded).toBeLessThan(plain);
    expect(rounded).toBeGreaterThan(plain * 0.7);
  });

  it('fixed-size rectangle is centered on the start point', () => {
    // 6 × 4 squares = 96 triangles, regardless of where the pointer goes
    expect(areaCells('rectfix', [10, 10], [50, 50], ot({ width: 6, height: 4 }))).toHaveLength(96);
    expect(areaCells('rectfix', [10, 10], [11, 11], ot({ width: 6, height: 4 }))).toHaveLength(96);
  });

  it('grid and inverse grid split the rectangle into complementary parts', () => {
    const box: [[number, number], [number, number]] = [[0, 0], [9, 9]];
    const all = areaCells('rect', ...box, O).length;
    const grid = areaCells('grid', ...box, ot({ spacing: 3 })).length;
    const inv = areaCells('invgrid', ...box, ot({ spacing: 3 })).length;
    expect(grid + inv).toBe(all);
    expect(grid).toBeGreaterThan(0);
    expect(inv).toBeGreaterThan(0);
  });

  it('checkerboard fills about half of the rectangle', () => {
    const all = areaCells('rect', [0, 0], [8, 8], O).length;
    const checker = areaCells('checker', [0, 0], [8, 8], ot({ spacing: 2 })).length;
    expect(checker / all).toBeGreaterThan(0.4);
    expect(checker / all).toBeLessThan(0.6);
  });

  it('circle is round: left and right halves have the same number of triangles', () => {
    const cells = areaCells('circle', [10, 10], [14, 10], O);
    expect(cells.length).toBeGreaterThan(40);
    const left = cells.filter((k) => Number(k.split(',')[0]) < 10).length;
    const right = cells.filter((k) => Number(k.split(',')[0]) >= 10).length;
    expect(Math.abs(left - right)).toBeLessThanOrEqual(4);
  });

  it('a ring arc of 360° has more cells than a 90° arc', () => {
    const quarter = areaCells('arc', [0, 0], [6, 0], ot({ arcDeg: 90 })).length;
    const full = areaCells('arc', [0, 0], [6, 0], ot({ arcDeg: 360 })).length;
    expect(quarter).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(quarter * 3);
  });
});

describe('line shapes', () => {
  it('L-shaped line is a horizontal and a vertical run', () => {
    const edges = lineEdges('lshape', [0, 0], [4, 3], ot({ horizontalFirst: true }));
    // 4 horizontal squares + 3 vertical squares = 7 unit edges
    expect(edges).toHaveLength(7);
    const ends = edges.map((e) => parseEdge(e));
    // The corner (4, 0) is shared by the horizontal and vertical run
    const corner = ends.filter(([p, q]) => (p[0] === 8 && p[1] === 0) || (q[0] === 8 && q[1] === 0));
    expect(corner.length).toBe(2);
  });

  it('vertical-first L-shape has the same length', () => {
    expect(lineEdges('lshape', [0, 0], [4, 3], ot({ horizontalFirst: false }))).toHaveLength(7);
  });

  it('parallel lines are two copies of the same line', () => {
    const one = lineEdges('straight', [0, 0], [6, 0], O);
    const two = lineEdges('parallel', [0, 0], [6, 0], ot({ gap: 2 }));
    expect(two).toHaveLength(one.length * 2);
  });

  it('straight line snaps to 45° and the target is line edges', () => {
    const t = shapeTarget('straight', [0, 0], [3, 3.2], O);
    expect(t.edges).toBeDefined();
    expect(t.edges!.length).toBeGreaterThan(0);
  });

  it('every line edge is a real triangle edge (touches a square)', () => {
    for (const e of lineEdges('parallel', [0, 0], [5, 3], ot({ gap: 1 }))) {
      expect(edgeCells(e)).toHaveLength(2);
    }
  });
});

describe('applying shapes to triangles and walls', () => {
  it('edges turned into triangles give the whole squares on both sides of each edge', () => {
    const cells = edgesToCells(['0,0;2,0']);
    // one square side: the two squares (0,0) and (0,-1), all four triangles of each
    const expected = [0, 1, 2, 3].flatMap((d) => [cellKey(0, 0, d), cellKey(0, -1, d)]);
    expect(cells.sort()).toEqual(expected.sort());
  });

  it('the outline of an area is the set of edges on its border', () => {
    const cells = areaCells('rect', [0, 0], [2, 2], O);
    // A 2×2 square has 8 unit sides on its border; the inner half-diagonals are not on the outline
    const outline = boundaryEdges(cells);
    expect(outline.length).toBe(8);
  });
});
