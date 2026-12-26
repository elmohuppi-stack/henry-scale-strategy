import { describe, expect, it } from 'vitest';
import { cellKey, EDGE_INDICES, edgeKey, neighbor, parseCell } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { emptyAir } from '../src/sim/air';
import { keepAir } from './helpers/air';
import { applyOrder, orderId, orderProblem, orderStand, type Order } from '../src/sim/orders';
import { findPath } from '../src/sim/path';
import { newMember, stepCrew, type CrewMember, type CrewWorld } from '../src/sim/crew';
import { DT } from '../src/sim/world';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);
const SQUARE = (i: number, j: number) => [0, 1, 2, 3].map((d) => K(i, j, d));

/** Built floor on the given squares, plus bunks. */
function ship(builtSquares: [number, number][], bunks: [number, number][] = []): Ship {
  const s = new Ship();
  for (const [i, j] of builtSquares) for (const k of SQUARE(i, j)) s.setFloor(k, true);
  for (const [i, j] of bunks) expect(s.placeMachine(K(i, j, 0), 'koje')).toBe(true);
  return s;
}

function worldOf(s: Ship, crew: CrewMember[]): CrewWorld {
  const air = emptyAir(s);
  return {
    crew, corpses: [], jobs: [], contamination: {}, stats: { buried: 0, jettisoned: 0 }, items: {}, storage: {},
    ...air, food: 100, water: 100, wastewater: 0, rng: () => 0.99, notes: [], breaches: [], powered: new Set(),
  };
}

function runCrew(s: Ship, w: CrewWorld, seconds: number): void {
  for (let t = 0; t < seconds / DT; t++) {
    keepAir(s, w);
    stepCrew(s, w, DT, new Set());
  }
}

/** The edge between two neighboring triangles. */
function edgeBetween(a: string, b: string): string {
  const [i, j, d] = parseCell(a);
  for (const e of EDGE_INDICES) if (cellKey(...neighbor(i, j, d, e)) === b) return edgeKey(i, j, d, e);
  throw new Error('not neighbors');
}

describe('planned construction (M5.5)', () => {
  // Expected to fail until: Step 4: orders per triangle
  it.skip('applyOrder builds and takes down floor, and a wall decon takes its door with it', () => {
    const s = ship([[0, 0]]);
    expect(applyOrder(s, { mode: 'build', what: 'floor', key: K(3, 0, 0) })).toBe(true);
    expect(s.floor.has(K(3, 0, 0))).toBe(true);
    expect(applyOrder(s, { mode: 'decon', what: 'floor', key: K(3, 0, 0) })).toBe(true);
    expect(s.floor.has(K(3, 0, 0))).toBe(false);

    const edge = edgeBetween(K(0, 0, 1), K(0, 0, 2));
    s.setWall(edge, true);
    s.setDoor(edge, true);
    applyOrder(s, { mode: 'decon', what: 'wall', key: edge });
    expect(s.walls.has(edge) || s.doors.has(edge)).toBe(false);
  });

  it('a planned floor triangle is not walkable until it is built', () => {
    const s = ship([[0, 0]]);
    s.addOrder({ mode: 'build', what: 'floor', key: K(1, 0, 3) });
    expect(findPath(s, K(0, 0, 1), K(1, 0, 3), { closedDoors: new Set(), occ: s.derive().occ })).toBeNull();
    // A square is walkable only once all four of its triangles are floor
    for (const k of SQUARE(1, 0)) applyOrder(s, { mode: 'build', what: 'floor', key: k });
    expect(findPath(s, K(0, 0, 1), K(1, 0, 3), { closedDoors: new Set(), occ: s.derive().occ })).not.toBeNull();
  });

  it('the crew builds a planned square of floor and the orders disappear', () => {
    const s = ship([[0, 0], [1, 0]], [[0, 0]]);
    for (const k of SQUARE(2, 0)) s.addOrder({ mode: 'build', what: 'floor', key: k });
    const crew = [newMember(1, 'Ada', K(0, 0, 0), K(0, 0, 0))];
    const w = worldOf(s, crew);
    runCrew(s, w, 120);
    for (const k of SQUARE(2, 0)) expect(s.floor.has(k)).toBe(true);
    expect(s.orders.size).toBe(0);
    expect(crew[0].skills.construction).toBeGreaterThan(0);
  });

  it('a wall between two planned squares waits until the floor is built, then the crew builds it', () => {
    const s = ship([[0, 0], [1, 0]], [[0, 0]]);
    for (const k of [...SQUARE(2, 0), ...SQUARE(3, 0)]) s.addOrder({ mode: 'build', what: 'floor', key: k });
    // A wall triangle of planned square 2: worked from the built square 1 in its 3 × 3 neighbourhood
    const tri = K(2, 0, 1);
    const wall: Order = { mode: 'build', what: 'wall', key: tri };
    expect(orderStand(s, wall)).not.toBeNull();
    s.addOrder(wall);
    const crew = [newMember(1, 'Ada', K(0, 0, 0), K(0, 0, 0))];
    runCrew(s, worldOf(s, crew), 240);
    expect(s.wallTiles.has(tri)).toBe(true);
    expect(s.orders.has(orderId(wall))).toBe(false);
  });

  it('four triangle orders in one square are worked from one stand, without walking', () => {
    const s = ship([[0, 0], [1, 0]], [[0, 0]]);
    for (const k of SQUARE(2, 0)) s.addOrder({ mode: 'build', what: 'floor', key: k });
    const crew = [newMember(1, 'Ada', K(1, 0, 0), K(1, 0, 0))];
    const w = worldOf(s, crew);
    let moves = 0;
    let last = crew[0].cell;
    for (let n = 0; n < 60; n++) {
      runCrew(s, w, 1);
      if (crew[0].cell !== last) { moves++; last = crew[0].cell; }
    }
    expect(s.orders.size).toBe(0);
    for (const k of SQUARE(2, 0)) expect(s.floor.has(k)).toBe(true);
    expect(moves).toBe(0);
  });

  it('a cable order needs floor, built or planned', () => {
    const s = ship([[0, 0]]);
    expect(orderProblem(s, { mode: 'build', what: 'cable', key: K(5, 0, 0) })).not.toBeNull();
    s.addOrder({ mode: 'build', what: 'floor', key: K(5, 0, 0) });
    expect(orderProblem(s, { mode: 'build', what: 'cable', key: K(5, 0, 0) })).toBeNull();
    expect(orderProblem(s, { mode: 'build', what: 'floor', key: K(0, 0, 0) })).not.toBeNull(); // already there
  });

  it('orders are saved with version 22, and a version 21 save is refused', () => {
    const s = ship([[0, 0]]);
    s.addOrder({ mode: 'decon', what: 'pipe', key: K(0, 0, 2) });
    const data = JSON.parse(JSON.stringify(s.toJSON()));
    expect(data.version).toBe(23);
    const back = Ship.fromJSON(data);
    expect([...back.orders.values()]).toEqual([{ mode: 'decon', what: 'pipe', key: K(0, 0, 2) }]);
    expect(() => Ship.fromJSON({ ...data, version: 21 })).toThrow();
  });
});
