import { describe, expect, it } from 'vitest';
import { cellKey, diagonalStrip } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { createSim, DT, stepSim, syncSim, type SimState } from '../src/sim/world';
import { levelOf } from '../src/sim/air';
import { findPath, type Walkable } from '../src/sim/path';
import { wallRing } from './helpers/walls';

/** Two rooms: a floor strip of 6 × 3 squares split by a wall column at i = 3, with one straight door at (3, 1). */
function twoRooms(): Ship {
  const s = new Ship();
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) for (let d = 0; d < 4; d++) s.setFloor(cellKey(i, j, d), true);
  wallRing(s, 6, 3);
  for (let j = 0; j < 3; j++) for (let d = 0; d < 4; d++) s.setWallTile(cellKey(3, j, d), true);
  expect(s.placeDoor('3,1', false)).toBe(true);
  return s;
}

describe('a straight door (plan §6 test 4)', () => {
  it('the door joins two rooms, and crew walk through it when it is open', () => {
    const s = twoRooms();
    expect(s.rooms().length).toBe(2);
    const walk: Walkable = { closedDoors: new Set(), occ: new Map() };
    expect(findPath(s, cellKey(1, 1, 0), cellKey(5, 1, 0), walk)).not.toBeNull();
  });

  it('a closed door blocks an unsuited crew member, and a suited one passes it', () => {
    const s = twoRooms();
    const door = s.outlines().doors;
    const closed = new Set(door);
    const unsuited: Walkable = { closedDoors: closed, occ: new Map(), unsafe: new Set() };
    expect(findPath(s, cellKey(1, 1, 0), cellKey(5, 1, 0), unsuited)).toBeNull();
    const suited: Walkable = { closedDoors: closed, occ: new Map(), unsafe: new Set(), suited: true };
    expect(findPath(s, cellKey(1, 1, 0), cellKey(5, 1, 0), suited)).not.toBeNull();
  });

  it('a closed door holds the pressure difference; an open door lets the gas through', () => {
    const run60 = (sim: SimState, s: Ship) => { for (let n = 0; n < 60 / DT; n++) stepSim(s, sim, DT); };
    // Closed: the left room is sealed, so its door stays shut and the pressures stay apart
    const a = twoRooms();
    const simA = createSim(a);
    simA.crew.length = 0;
    syncSim(a, simA);
    const left = a.roomAt(cellKey(1, 1, 0))!, right = a.roomAt(cellKey(5, 1, 0))!;
    simA.o2[left.anchor] = 21 * left.cells.length;
    simA.o2[right.anchor] = 0;
    a.setSealed(left.anchor, true);
    run60(simA, a);
    expect(levelOf(simA, 'o2', left.anchor, left.cells.length)).toBeGreaterThan(20);
    expect(levelOf(simA, 'o2', right.anchor, right.cells.length)).toBeLessThan(1);
    // Open: pressures within DOOR_CLOSE_KPA of each other, so the door stays open and the gas flows through it
    const b = twoRooms();
    const simB = createSim(b);
    simB.crew.length = 0;
    syncSim(b, simB);
    const lb = b.roomAt(cellKey(1, 1, 0))!, rb = b.roomAt(cellKey(5, 1, 0))!;
    simB.o2[lb.anchor] = 21 * lb.cells.length;
    simB.o2[rb.anchor] = 18 * rb.cells.length;
    run60(simB, b);
    expect(levelOf(simB, 'o2', rb.anchor, rb.cells.length)).toBeGreaterThan(18.5);
  });
});

describe('a diagonal door (plan §6 test 4)', () => {
  it('closed, it holds the pressure difference between its two rooms', () => {
    const s = new Ship();
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) for (let d = 0; d < 4; d++) s.setFloor(cellKey(i, j, d), true);
    wallRing(s, 6, 6);
    for (const k of diagonalStrip(0, 0, 6, '/')) s.setWallTile(k, true);
    expect(s.setDiagonalDoor(['2,2', '2,3'])).toBe(true);
    expect(s.rooms().length).toBe(2);
    const sim = createSim(s);
    sim.crew.length = 0;
    syncSim(s, sim);
    const low = s.roomAt(cellKey(5, 0, 0))!, up = s.roomAt(cellKey(0, 5, 0))!;
    sim.o2[low.anchor] = 21 * low.cells.length;
    sim.o2[up.anchor] = 0;
    s.setSealed(low.anchor, true);
    for (let n = 0; n < 60 / DT; n++) stepSim(s, sim, DT);
    expect(levelOf(sim, 'o2', low.anchor, low.cells.length)).toBeGreaterThan(20);
    expect(levelOf(sim, 'o2', up.anchor, up.cells.length)).toBeLessThan(1);
  });
});
