import { describe, expect, it } from 'vitest';
import { cellKey, diagonalStrip } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { findPath, type Walkable } from '../src/sim/path';
import { wallRing } from './helpers/walls';
import { diagonalKey, type Order, orderId, orderProblem } from '../src/sim/orders';
import { newMember, stepCrew, type CrewWorld } from '../src/sim/crew';
import { emptyAir } from '../src/sim/air';
import { keepAir } from './helpers/air';
import { DT } from '../src/sim/world';

/** A box of floor (cols 0..n-1, rows 0..n-1) with its outer ring of walls. */
function box(n: number): Ship {
  const s = new Ship();
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let d = 0; d < 4; d++) s.setFloor(cellKey(i, j, d), true);
  wallRing(s, n, n);
  return s;
}

describe('diagonal strip (step 6)', () => {
  it('one step of a "/" strip is two half squares: (k,k) upper-left and (k,k+1) lower-right', () => {
    const tris = diagonalStrip(0, 0, 1, '/').sort();
    expect(tris).toEqual([cellKey(0, 0, 2), cellKey(0, 0, 3), cellKey(0, 1, 0), cellKey(0, 1, 1)].sort());
  });

  it('a "/" strip across a box splits it into two rooms with no leak points', () => {
    const s = box(6);
    for (const k of diagonalStrip(0, 0, 6, '/')) s.setWallTile(k, true);
    expect(s.rooms().length).toBe(2);
    expect(s.leakPointList()).toEqual([]);
  });

  it('a "\\" strip across a box is airtight too', () => {
    const s = box(6);
    for (const k of diagonalStrip(0, 5, 6, '\\')) s.setWallTile(k, true);
    expect(s.rooms().length).toBe(2);
    expect(s.leakPointList()).toEqual([]);
  });

  it('a diagonal door on the strip joins the two rooms: crew pass it, and it holds the wall airtight when closed', () => {
    const s = box(6);
    for (const k of diagonalStrip(0, 0, 6, '/')) s.setWallTile(k, true);
    const walk: Walkable = { closedDoors: new Set(), occ: new Map() };
    // lower-right room (3,0) to upper-left room (0,5): blocked by the strip
    expect(findPath(s, cellKey(3, 0, 0), cellKey(0, 5, 0), walk)).toBeNull();
    expect(s.setDiagonalDoor(['2,2', '2,3'])).toBe(true);
    expect(s.rooms().length).toBe(2);
    expect(s.leakPointList()).toEqual([]);
    expect(findPath(s, cellKey(3, 0, 0), cellKey(0, 5, 0), walk)).not.toBeNull();
  });

  it('a diagonal door needs the strip: elsewhere it changes nothing', () => {
    const s = box(6);
    for (const k of diagonalStrip(0, 0, 6, '/')) s.setWallTile(k, true);
    const before = s.wallTiles.size;
    expect(s.setDiagonalDoor(['4,0', '4,1'])).toBe(false);
    expect(s.wallTiles.size).toBe(before);
    expect(s.doorGroups.size).toBe(0);
  });
});

describe('diagonal door as a crew order (plan §3.5, §3.8)', () => {
  /** A 6 × 6 box split by a "/" strip, with the crew member in the lower-right room. */
  function stripped(): Ship {
    const s = box(6);
    for (const k of diagonalStrip(0, 0, 6, '/')) s.setWallTile(k, true);
    return s;
  }

  it('canDiagonalDoor says yes on the strip and changes nothing on the ship', () => {
    const s = stripped();
    const walls = s.wallTiles.size;
    expect(s.canDiagonalDoor(['2,2', '2,3'])).toBe(true);
    expect(s.canDiagonalDoor(['4,0', '4,1'])).toBe(false);
    expect(s.wallTiles.size).toBe(walls);
    expect(s.doorGroups.size).toBe(0);
  });

  it('the order is refused with a reason off the strip, and accepted on it', () => {
    const s = stripped();
    const off: Order = { mode: 'build', what: 'diagonalDoor', key: diagonalKey('4,0', '4,1') };
    expect(orderProblem(s, off)).not.toBeNull();
    const on: Order = { mode: 'build', what: 'diagonalDoor', key: diagonalKey('2,3', '2,2') };
    expect(orderProblem(s, on)).toBeNull();
    expect(on.key).toBe('2,2;2,3');
  });

  it('the crew builds the planned diagonal door, and the order disappears', () => {
    const s = stripped();
    const o: Order = { mode: 'build', what: 'diagonalDoor', key: diagonalKey('2,2', '2,3') };
    s.addOrder(o);
    const crew = [newMember(1, 'Ada', cellKey(4, 0, 0), cellKey(4, 0, 0))];
    const w = { crew, corpses: [], jobs: [], contamination: {}, stats: { buried: 0, jettisoned: 0 }, items: {}, storage: {}, ...emptyAir(s), food: 100, water: 100, wastewater: 0, rng: () => 0.99, notes: [], breaches: [], powered: new Set<string>() } as CrewWorld;
    for (let t = 0; t < 600 / DT && s.orders.has(orderId(o)); t++) { keepAir(s, w); stepCrew(s, w, DT, new Set()); }
    expect(s.doorAt('2,2')?.squares.length).toBe(2);
    expect(s.orders.has(orderId(o))).toBe(false);
    expect(s.rooms().length).toBe(2);
    expect(s.leakPointList()).toEqual([]);
  });
});
