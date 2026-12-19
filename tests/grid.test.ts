import { describe, expect, it } from 'vitest';
import {
  EDGE_INDICES, cellEdges, cellKey, cellLattice, cellsInPolygon, centroid, edgeCells, edgeKey, isLatticePoint,
  isUp, nearestEdge, nearestLattice, neighbor, pointInCell, pointToCell, straightLine, TH,
} from '../src/sim/grid';

const sample: [number, number][] = [];
for (let r = -3; r <= 3; r++) for (let c = -4; c <= 4; c++) sample.push([c, r]);

describe('Dreiecksraster', () => {
  it('wechselt die Ausrichtung schachbrettartig', () => {
    expect(isUp(0, 0)).toBe(true);
    expect(isUp(1, 0)).toBe(false);
    expect(isUp(0, 1)).toBe(false);
    expect(isUp(1, 1)).toBe(true);
  });

  it('hat nur gültige Gitterpunkte als Ecken', () => {
    for (const [c, r] of sample) for (const p of cellLattice(c, r)) expect(isLatticePoint(p)).toBe(true);
  });

  it('Nachbarschaft ist symmetrisch und teilt dieselbe Kante', () => {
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

  it('edgeCells liefert genau die beiden Felder an der Kante', () => {
    for (const [c, r] of sample) {
      for (const e of EDGE_INDICES) {
        const cells = edgeCells(edgeKey(c, r, e)).map(([a, b]) => cellKey(a, b)).sort();
        const expected = [cellKey(c, r), cellKey(...neighbor(c, r, e))].sort();
        expect(cells).toEqual(expected);
      }
    }
  });

  it('findet das Feld zu einem Punkt', () => {
    for (const [c, r] of sample) {
      const [x, y] = centroid(c, r);
      expect(pointInCell(x, y, c, r)).toBe(true);
      expect(pointToCell(x, y)).toEqual([c, r]);
    }
  });

  it('findet die nächste Kante', () => {
    const [x, y] = centroid(2, 0); // Spitze oben → waagerechte Kante unten
    expect(nearestEdge(x, y + TH / 3 - 0.01)).toBe(edgeKey(2, 0, 2));
    for (const k of cellEdges(3, 1)) expect(typeof k).toBe('string');
  });

  it('rastet auf den nächsten Gitterpunkt ein', () => {
    expect(nearestLattice(0.02, TH + 0.03)).toEqual([0, 1]);
    expect(nearestLattice(0.49, 0.01)).toEqual([1, 0]);
  });

  it('zieht gerade Linien in den sechs Richtungen', () => {
    const waagerecht = straightLine([1, 0], 3.1, 0.2);
    expect(waagerecht.edges).toHaveLength(3);
    expect(waagerecht.end).toEqual([7, 0]);
    const schraeg = straightLine([1, 0], 0.5 + 1, 2 * TH);
    expect(schraeg.end).toEqual([3, 2]);
    expect(schraeg.edges).toHaveLength(2);
  });

  it('füllt ein Trapez mit der erwarteten Anzahl Felder', () => {
    // Trapez über 2 Zeilen, oben 2 Kanten breit, unten 4: Zeile 0 hat 5 Felder, Zeile 1 hat 7
    const cells = cellsInPolygon([[1, 2], [9, 2], [7, 0], [3, 0]]);
    expect(cells).toHaveLength(12);
  });
});
