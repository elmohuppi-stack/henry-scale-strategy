import { describe, expect, it } from 'vitest';
import { cellKey } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { O2_STANDARD } from '../src/sim/constants';
import { createSim, DT, stepSim, syncSim } from '../src/sim/world';
import { wallRing } from './helpers/walls';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);

/** Two rooms (cols 0–4 and 6–10, rows 0–2) with a full wall column at col 5, except one door square if `door`. */
function twoRooms(door: boolean): Ship {
  const s = new Ship();
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 11; i++) {
      if (i === 5 && !(door && j === 1)) continue;
      for (let d = 0; d < 4; d++) s.setFloor(K(i, j, d), true);
    }
  }
  wallRing(s, 11, 3);
  for (let j = 0; j < 3; j++) {
    if (door && j === 1) continue;
    for (let d = 0; d < 4; d++) s.setWallTile(K(5, j, d), true);
  }
  if (door) expect(s.setDoorGroup(['5,1'])).toBe(true);
  return s;
}

/** A sim with air in both rooms and a fire lit in the left room, spreading deterministically. */
function burning(s: Ship) {
  const sim = createSim(s, () => 0);
  sim.crew.length = 0;
  sim.water = 0;
  syncSim(s, sim);
  for (const room of s.rooms()) {
    sim.o2[room.anchor] = O2_STANDARD * room.cells.length;
    sim.co2[room.anchor] = 0.5 * room.cells.length;
  }
  sim.fire[K(1, 1, 0)] = 1;
  const right = s.roomAt(K(8, 1, 0))!.anchor;
  return { sim, right };
}

function firesIn(s: Ship, sim: { fire: Record<string, number> }, anchor: string): number {
  return Object.keys(sim.fire).filter((k) => s.roomAt(k)?.anchor === anchor).length;
}

describe('fire on triangle tiles (step 5)', () => {
  it('fire stays behind a sealed wall', () => {
    const s = twoRooms(false);
    const { sim, right } = burning(s);
    for (let n = 0; n < 40 / DT; n++) stepSim(s, sim, DT);
    expect(firesIn(s, sim, s.roomAt(K(1, 1, 0))!.anchor)).toBeGreaterThan(0);
    expect(firesIn(s, sim, right)).toBe(0);
  });

  it('fire crosses an open door square', () => {
    const s = twoRooms(true);
    const { sim, right } = burning(s);
    for (let n = 0; n < 40 / DT; n++) stepSim(s, sim, DT);
    expect(firesIn(s, sim, right)).toBeGreaterThan(0);
  });
});
