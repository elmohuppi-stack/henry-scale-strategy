import { describe, expect, it } from 'vitest';
import { cellKey } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { createDefaultShip } from '../src/sim/defaultShip';
import { findPath, type Walkable } from '../src/sim/path';
import { wallRing } from './helpers/walls';

describe('walkable squares and machines (plan §6 test 3)', () => {
  it('a machine cannot be placed on a square with a wall tile in it', () => {
    const s = new Ship();
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let d = 0; d < 4; d++) s.setFloor(cellKey(i, j, d), true);
    wallRing(s, 4, 4);
    s.setWallTile(cellKey(2, 2, 1), true); // one triangle of square (2, 2) is a wall
    expect(s.machineProblem(cellKey(2, 2, 0), 'koje')).not.toBeNull();
    expect(s.placeMachine(cellKey(2, 2, 0), 'koje')).toBe(false);
    expect(s.machineProblem(cellKey(1, 1, 0), 'koje')).toBeNull();
  });
});

describe('the example ship (plan §6 test 8)', () => {
  it('has 0 leak points, and every bed can be reached from a room', () => {
    const ship = createDefaultShip();
    expect(ship.leakPointList()).toEqual([]);
    const beds = [...ship.machines].filter(([, t]) => t === 'koje').map(([a]) => a);
    expect(beds.length).toBeGreaterThan(0);
    const start = ship.rooms()[0].anchor;
    const occ = ship.occupancy();
    for (const bed of beds) {
      const walk: Walkable = { closedDoors: new Set(), occ, goalAnchor: bed };
      expect(findPath(ship, start, bed, walk), `bed ${bed}`).not.toBeNull();
    }
  });
});
