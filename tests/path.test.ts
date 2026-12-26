import { describe, expect, it } from 'vitest';
import { cellKey, EDGE_INDICES, edgeKey, neighbor } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { findNearest, findPath, steps, type Walkable } from '../src/sim/path';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);

/** A strip of floor, cols squares wide and one square high. */
function strip(cols: number): Ship {
  const s = new Ship();
  for (let i = 0; i < cols; i++) for (let d = 0; d < 4; d++) s.setFloor(K(i, 0, d), true);
  return s;
}

const open = (): Walkable => ({ closedDoors: new Set(), occ: new Map() });

describe('pathfinding (M5a)', () => {
  it('finds a way along a strip and ends on the goal', () => {
    const s = strip(6);
    const p = findPath(s, K(0, 0, 0), K(5, 0, 2), open());
    expect(p).not.toBeNull();
    // Paths are squares: the goal square comes back as its anchor (overhaul step 4)
    expect(p![p!.length - 1]).toBe(K(5, 0, 0));
    // every step is a real neighbor step
    let prev = K(0, 0, 0);
    for (const k of p!) {
      expect(steps(s, prev, open())).toContain(k);
      prev = k;
    }
  });

  it('returns an empty path when already at the goal', () => {
    const s = strip(2);
    expect(findPath(s, K(0, 0, 0), K(0, 0, 0), open())).toEqual([]);
  });

  it('finds no way to floor that is not connected', () => {
    const s = strip(2);
    s.setFloor(K(9, 0, 0), true);
    expect(findPath(s, K(0, 0, 0), K(9, 0, 0), open())).toBeNull();
  });

  it('a machine footprint blocks the way, except for the goal itself', () => {
    const s = strip(5);
    expect(s.placeMachine(K(2, 0, 0), 'koje')).toBe(true);
    const occ = s.derive().occ;
    const walk: Walkable = { closedDoors: new Set(), occ };
    // the bunk fills the only way through the strip
    expect(findPath(s, K(0, 0, 0), K(4, 0, 0), walk)).toBeNull();
    // but the bunk itself can be reached
    const toBunk = findPath(s, K(0, 0, 0), K(2, 0, 0), walk);
    expect(toBunk).not.toBeNull();
    expect(toBunk![toBunk!.length - 1]).toBe(K(2, 0, 0));
  });

  it('a closed door blocks the step through its edge', () => {
    // Two squares side by side: the only edges between them are the ones on the shared side.
    const s = strip(2);
    const from = K(0, 0, 0);
    // every edge that leads from square 0 into square 1
    const crossing: string[] = [];
    for (let d = 0; d < 4; d++) {
      for (const e of EDGE_INDICES) {
        if (cellKey(...neighbor(0, 0, d, e)).startsWith('1,')) crossing.push(edgeKey(0, 0, d, e));
      }
    }
    expect(crossing.length).toBeGreaterThan(0);
    const blocked: Walkable = { closedDoors: new Set(crossing), occ: new Map() };
    expect(findPath(s, from, K(1, 0, 0), blocked)).toBeNull();
    expect(findPath(s, from, K(1, 0, 0), open())).not.toBeNull();
  });

  it('findNearest stops at the first triangle that matches', () => {
    const s = strip(8);
    const p = findNearest(s, K(0, 0, 0), (k) => k.startsWith('4,'), open());
    expect(p).not.toBeNull();
    expect(p![p!.length - 1].startsWith('4,')).toBe(true);
    expect(findNearest(s, K(0, 0, 0), (k) => k.startsWith('99,'), open())).toBeNull();
  });
});
