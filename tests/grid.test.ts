import { describe, expect, it } from 'vitest';
import {
  EDGE_INDICES, cellCorners, cellKey, cellLattice, cellsInPolygon, centroid, edgeCells, edgeKey, isLatticePoint,
  nearestEdge, nearestLattice, neighbor, pointInCell, pointToCell, squareCenter, straightLine,
} from '../src/sim/grid';

const sample: [number, number, number][] = [];
for (let j = -2; j <= 2; j++) for (let i = -3; i <= 3; i++) for (let d = 0; d < 4; d++) sample.push([i, j, d]);

describe('Square grid with four triangles per square', () => {
  it('has four triangles per square, all with the square center as one corner', () => {
    const c = squareCenter(cellKey(2, 3, 0));
    expect(c).toEqual([2.5, 3.5]);
    for (let d = 0; d < 4; d++) {
      const pts = cellCorners(2, 3, d);
      expect(pts).toContainEqual(c);
    }
  });

  it('uses only valid lattice points as corners', () => {
    for (const [i, j, d] of sample) for (const p of cellLattice(i, j, d)) expect(isLatticePoint(p)).toBe(true);
  });

  it('neighborhood is symmetric and shares the same edge', () => {
    for (const [i, j, d] of sample) {
      for (const e of EDGE_INDICES) {
        const n = neighbor(i, j, d, e);
        const back = EDGE_INDICES.filter((e2) => {
          const m = neighbor(n[0], n[1], n[2], e2);
          return m[0] === i && m[1] === j && m[2] === d;
        });
        expect(back).toHaveLength(1);
        expect(edgeKey(n[0], n[1], n[2], back[0])).toBe(edgeKey(i, j, d, e));
      }
    }
  });

  it('edgeCells returns exactly the two triangles on the edge', () => {
    for (const [i, j, d] of sample) {
      for (const e of EDGE_INDICES) {
        const cells = edgeCells(edgeKey(i, j, d, e)).map((c) => cellKey(...c)).sort();
        const expected = [cellKey(i, j, d), cellKey(...neighbor(i, j, d, e))].sort();
        expect(cells).toEqual(expected);
      }
    }
  });

  it('finds the triangle for a point', () => {
    for (const [i, j, d] of sample) {
      const [x, y] = centroid(i, j, d);
      expect(pointInCell(x, y, [i, j, d])).toBe(true);
      expect(pointToCell(x, y)).toEqual([i, j, d]);
    }
  });

  it('finds the nearest edge: a point just inside the bottom side of square (2,0)', () => {
    expect(nearestEdge(2.5, 0.05)).toBe(edgeKey(2, 0, 0, 2));
  });

  it('snaps to the nearest lattice point', () => {
    expect(nearestLattice(0.02, 0.03)).toEqual([0, 0]);
    expect(nearestLattice(0.5, 0.5)).toEqual([1, 1]);
  });

  it('draws straight lines along the eight directions', () => {
    const horizontal = straightLine([0, 0], 3.1, 0.2);
    expect(horizontal.edges).toHaveLength(3);
    expect(horizontal.end).toEqual([6, 0]);
    const diagonal = straightLine([0, 0], 1.1, 1.1);
    expect(diagonal.end).toEqual([2, 2]);
    expect(diagonal.edges).toHaveLength(2);
  });

  it('a diagonal from a square center goes through corners and centers', () => {
    const line = straightLine([1, 1], 2, 2);
    expect(line.edges).toHaveLength(3);
    expect(line.end).toEqual([4, 4]);
  });

  it('fills a rectangle of 2 × 1 squares with 8 triangles', () => {
    const cells = cellsInPolygon([[0, 0], [4, 0], [4, 2], [0, 2]]);
    expect(cells).toHaveLength(8);
  });
});
