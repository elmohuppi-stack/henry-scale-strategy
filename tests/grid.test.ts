import { describe, expect, it } from 'vitest';
import {
  EDGE_INDICES, cellEdges, cellKey, cellLattice, cellsInPolygon, centroid, edgeCells, edgeKey, isLatticePoint,
  isUp, nearestEdge, nearestLattice, neighbor, pointInCell, pointToCell, straightLine, TH,
} from '../src/sim/grid';

const sample: [number, number][] = [];
for (let r = -3; r <= 3; r++) for (let c = -4; c <= 4; c++) sample.push([c, r]);

describe('Triangle grid', () => {
  it('alternates orientation like a checkerboard', () => {
    expect(isUp(0, 0)).toBe(true);
    expect(isUp(1, 0)).toBe(false);
    expect(isUp(0, 1)).toBe(false);
    expect(isUp(1, 1)).toBe(true);
  });

  it('has only valid lattice points as corners', () => {
    for (const [c, r] of sample) for (const p of cellLattice(c, r)) expect(isLatticePoint(p)).toBe(true);
  });

  it('neighborhood is symmetric and shares the same edge', () => {
    for (const [c, r] of sample) {
      for (const e of EDGE_INDICES) {
        const [c2, r2] = neighbor(c, r, e);
        const back = EDGE_INDICES.filter((e2) => {
          const [c3, r3] = neighbor(c2, r2, e2);
          return c3 === c && r3 === r;
        });
        expect(back).toHaveLength(1);
        expect(edgeKey(c2, r2, back[0])).toBe(edgeKey(c, r, e));
      }
    }
  });

  it('edgeCells returns exactly the two cells on the edge', () => {
    for (const [c, r] of sample) {
      for (const e of EDGE_INDICES) {
        const cells = edgeCells(edgeKey(c, r, e)).map(([a, b]) => cellKey(a, b)).sort();
        const expected = [cellKey(c, r), cellKey(...neighbor(c, r, e))].sort();
        expect(cells).toEqual(expected);
      }
    }
  });

  it('finds the cell for a point', () => {
    for (const [c, r] of sample) {
      const [x, y] = centroid(c, r);
      expect(pointInCell(x, y, c, r)).toBe(true);
      expect(pointToCell(x, y)).toEqual([c, r]);
    }
  });

  it('finds the nearest edge', () => {
    const [x, y] = centroid(2, 0); // point up → horizontal edge at the bottom
    expect(nearestEdge(x, y + TH / 3 - 0.01)).toBe(edgeKey(2, 0, 2));
    for (const k of cellEdges(3, 1)) expect(typeof k).toBe('string');
  });

  it('snaps to the nearest lattice point', () => {
    expect(nearestLattice(0.02, TH + 0.03)).toEqual([0, 1]);
    expect(nearestLattice(0.49, 0.01)).toEqual([1, 0]);
  });

  it('draws straight lines in the six directions', () => {
    const waagerecht = straightLine([1, 0], 3.1, 0.2);
    expect(waagerecht.edges).toHaveLength(3);
    expect(waagerecht.end).toEqual([7, 0]);
    const schraeg = straightLine([1, 0], 0.5 + 1, 2 * TH);
    expect(schraeg.end).toEqual([3, 2]);
    expect(schraeg.edges).toHaveLength(2);
  });

  it('fills a trapezoid with the expected number of cells', () => {
    // Trapezoid over 2 rows, 2 edges wide at the top, 4 at the bottom: row 0 has 5 cells, row 1 has 7
    const cells = cellsInPolygon([[1, 2], [9, 2], [7, 0], [3, 0]]);
    expect(cells).toHaveLength(12);
  });
});
