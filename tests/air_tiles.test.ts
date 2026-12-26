import { describe, expect, it } from 'vitest';
import { cellKey } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { createSim, DT, stepSim, syncSim } from '../src/sim/world';
import { wallRing } from './helpers/walls';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);

/** A room of cols × rows squares of floor, closed by wall squares (triangle-tiles §3.4 leak points). */
function room(cols: number, rows: number): Ship {
  const s = new Ship();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) for (let d = 0; d < 4; d++) s.setFloor(K(i, j, d), true);
  wallRing(s, cols, rows);
  return s;
}

describe('air in a room with leak points (triangle-tiles step 3)', () => {
  it('a sealed room keeps its air', () => {
    const s = room(4, 3);
    const sim = createSim(s);
    sim.crew.length = 0;
    sim.water = 0;
    syncSim(s, sim);
    const anchor = s.roomAt(K(0, 0, 0))!.anchor;
    expect(s.rooms()[0].leaks).toBe(0);
    sim.o2[anchor] = 100;
    for (let n = 0; n < 60 / DT; n++) stepSim(s, sim, DT);
    expect(sim.o2[anchor]).toBeCloseTo(100, 6);
  });

  it('a room with a gap in its wall vents', () => {
    const s = room(4, 3);
    // Open one wall triangle on the left side: its floor now touches space through points
    expect(s.setWallTile(K(-1, 1, 1), false)).toBe(true);
    const sim = createSim(s);
    sim.crew.length = 0;
    sim.water = 0;
    syncSim(s, sim);
    const anchor = s.roomAt(K(0, 0, 0))!.anchor;
    expect(s.rooms()[0].leaks).toBeGreaterThan(0);
    sim.o2[anchor] = 100;
    for (let n = 0; n < 2 / DT; n++) stepSim(s, sim, DT);
    expect(sim.o2[anchor]).toBeLessThan(100);
  });
});

describe('leak point dots (step 6)', () => {
  it('a sealed room has no leak point dots, and a gap in its wall shows them', () => {
    const s = new Ship();
    for (let i = 0; i < 4; i++) for (let d = 0; d < 4; d++) s.setFloor(cellKey(i, 0, d), true);
    wallRing(s, 4, 1);
    expect(s.leakPointList()).toEqual([]);
    s.setWallTile(cellKey(2, 1, 0), false); // the wall triangle above the room, touching its top floor triangle
    expect(s.leakPointList().length).toBeGreaterThan(0);
  });
});
