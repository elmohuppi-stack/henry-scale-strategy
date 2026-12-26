import { describe, expect, it } from 'vitest';
import { cellKey, diagonalStrip } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { wallRing } from './helpers/walls';
import { createSim, DT, stepSim, syncSim, type SimState } from '../src/sim/world';
import { levelOf } from '../src/sim/air';

/**
 * Plan §6 test 1: each row of the §3.3 table. A 6 × 6 box of floor with a ring of walls round it. The pattern splits
 * the box into two sides. Airtight means the two sides are two rooms (air does not pass the wall, not even through a
 * shared point). A leaking pattern leaves them one room.
 */
function box(): Ship {
  const s = new Ship();
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) for (let d = 0; d < 4; d++) s.setFloor(cellKey(i, j, d), true);
  wallRing(s, 6, 6);
  return s;
}
const sides = (s: Ship): number => s.rooms().length;

describe('wall patterns (plan §3.3 table)', () => {
  it('straight row of full squares: airtight', () => {
    const s = box();
    for (let j = 0; j < 6; j++) for (let d = 0; d < 4; d++) s.setWallTile(cellKey(3, j, d), true);
    expect(sides(s)).toBe(2);
    expect(s.leakPointList()).toEqual([]);
  });

  it('straight row, 3 of 4 triangles per square (the right side left out): airtight', () => {
    const s = box();
    for (let j = 0; j < 6; j++) for (const d of [0, 2, 3]) s.setWallTile(cellKey(3, j, d), true);
    expect(sides(s)).toBe(2);
  });

  it('straight "diamonds" (the two triangles on each side of a square side): leaks', () => {
    const s = box();
    for (let j = 0; j < 6; j++) {
      s.setWallTile(cellKey(2, j, 1), true);
      s.setWallTile(cellKey(3, j, 3), true);
    }
    expect(sides(s)).toBe(1);
  });

  it('straight row of single triangles (one per square): leaks', () => {
    const s = box();
    for (let j = 0; j < 6; j++) s.setWallTile(cellKey(3, j, 3), true);
    expect(sides(s)).toBe(1);
  });

  it('diagonal stair of full squares: leaks where the squares meet', () => {
    const s = box();
    for (let k = 0; k < 6; k++) for (let d = 0; d < 4; d++) s.setWallTile(cellKey(k, k, d), true);
    expect(sides(s)).toBe(1);
  });

  it('diagonal line of half squares (one half per step): leaks where they meet', () => {
    const s = box();
    for (const k of diagonalStrip(0, 0, 6, '/')) {
      const [i, j, d] = k.split(',').map(Number);
      if (d === 2) s.setWallTile(cellKey(i, j, d), true); // the top half of each step only
    }
    expect(sides(s)).toBe(1);
  });

  it('diagonal strip of two half squares per step: airtight', () => {
    const s = box();
    for (const k of diagonalStrip(0, 0, 6, '/')) s.setWallTile(k, true);
    expect(sides(s)).toBe(2);
    expect(s.leakPointList()).toEqual([]);
  });

  it('diagonal: full square plus the next square\'s half on one side: airtight', () => {
    const s = box();
    for (let k = 0; k < 6; k++) for (let d = 0; d < 4; d++) s.setWallTile(cellKey(k, k, d), true);
    for (let k = 0; k < 5; k++) {
      // The lower-right half of the next square along the diagonal: the triangles facing the square below it
      s.setWallTile(cellKey(k, k + 1, 0), true);
      s.setWallTile(cellKey(k, k + 1, 1), true);
    }
    expect(sides(s)).toBe(2);
  });
});

describe('air behind a diagonal wall (plan §6 test 5)', () => {
  /** The box with the "/" strip as its wall, the lower-right room at 21 kPa O2, no crew. */
  function sealedStrip(leakOneHalf: boolean): { s: Ship; sim: SimState; anchor: string; cells: number } {
    const s = box();
    const strip = diagonalStrip(0, 0, 6, '/');
    strip.forEach((k, n) => {
      if (leakOneHalf && n === 0) { s.setFloor(k, false); return; } // a pinhole: this triangle is space, not floor or wall
      s.setWallTile(k, true);
    });
    const sim = createSim(s);
    sim.crew.length = 0;
    syncSim(s, sim);
    const room = s.roomAt(cellKey(5, 0, 0))!;
    sim.o2[room.anchor] = 21 * room.cells.length;
    return { s, sim, anchor: room.anchor, cells: room.cells.length };
  }
  const run60 = (s: Ship, sim: SimState) => { for (let n = 0; n < 60 / DT; n++) stepSim(s, sim, DT); };

  it('an airtight diagonal keeps the room at 21 kPa for 60 sim seconds', () => {
    const { s, sim, anchor, cells } = sealedStrip(false);
    run60(s, sim);
    expect(levelOf(sim, 'o2', anchor, cells)).toBeGreaterThan(20.5);
  });

  it('a leaking diagonal drops the room below 2 kPa within 60 sim seconds', () => {
    const { s, sim, anchor, cells } = sealedStrip(true);
    expect(s.leakPointList().length).toBeGreaterThan(0);
    run60(s, sim);
    expect(levelOf(sim, 'o2', anchor, cells)).toBeLessThan(2);
  });
});
