import { describe, expect, it } from 'vitest';
import { cellKey, EDGE_INDICES, edgeKey, neighbor } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { createSim, DT, stepSim, syncSim, type SimState } from '../src/sim/world';
import { orderWork } from '../src/sim/orders';
import { VACUUM_KPA } from '../src/sim/constants';
import { createDefaultShip } from './helpers/exampleShip';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);

/** One square of four triangles: a room with four outer edges. */
function square(): Ship {
  const s = new Ship();
  for (let d = 0; d < 4; d++) s.setFloor(K(0, 0, d), true);
  return s;
}

/** A simulation of `s` with no crew, and every room at `kpa` of O2 and of CO2. */
function airAt(s: Ship, kpa: number): SimState {
  const sim = createSim(s);
  sim.crew.length = 0;
  sim.water = 0;
  syncSim(s, sim);
  for (const room of s.rooms()) {
    sim.o2[room.anchor] = kpa * room.cells.length;
    sim.co2[room.anchor] = kpa * room.cells.length;
  }
  return sim;
}

describe('hull plating follows the floor', () => {
  // Expected to fail until: Step 7: hull plating is removed; port to wall tiles
  it.skip('a new triangle plates its outer edges, and the shared edge with the floor next to it is no longer hull', () => {
    const s = new Ship();
    s.setFloor(K(0, 0, 0), true);
    expect(s.hull.size).toBe(3);
    const e = EDGE_INDICES[0];
    const n = cellKey(...neighbor(0, 0, 0, e));
    const shared = edgeKey(0, 0, 0, e);
    expect(s.hull.has(shared)).toBe(true);
    s.setFloor(n, true);
    expect(s.hull.has(shared)).toBe(false);
    expect(s.hull.size).toBe(4); // 3 + 3 edges, the shared one counts for neither
    expect(s.openEdges()).toEqual([]);
  });

  // Expected to fail until: Step 7: hull plating is removed; port to wall tiles
  it.skip('removing a triangle plates the edges that its neighbours now share with empty space', () => {
    const s = new Ship();
    s.setFloor(K(0, 0, 0), true);
    const e = EDGE_INDICES[0];
    const n = cellKey(...neighbor(0, 0, 0, e));
    s.setFloor(n, true);
    s.setFloor(K(0, 0, 0), false);
    expect(s.hull.has(edgeKey(0, 0, 0, e))).toBe(true);
    expect(s.hull.size).toBe(3);
  });

  // Expected to fail until: Step 7: hull plating is removed
  it.skip('floor work includes one unit of plating for each outer side of the square it creates', () => {
    // Overhaul step 5: a floor order is a whole square with four sides
    const s = new Ship();
    expect(orderWork(s, { mode: 'build', what: 'floor', key: K(0, 0, 0) })).toBe(1 + 4);
    s.setSquare(0, 0, true);
    expect(orderWork(s, { mode: 'build', what: 'floor', key: K(1, 0, 0) })).toBe(1 + 3);
  });
});

describe('open plating drains a room to vacuum', () => {
  // Expected to fail until: Step 7: hull plating is removed; port to wall tiles
  it.skip('one open edge loses 60 % of the gas per sim second and is vacuum after 5 s', () => {
    const s = square();
    const open = s.hullEdges()[0];
    const sim = airAt(s, 21);
    const anchor = s.rooms()[0].anchor;
    expect(s.setPlate(open, false)).toBe(true); // while the ship runs: the log notes it
    expect(s.openEdges()).toEqual([open]);
    for (let n = 0; n < 10; n++) stepSim(s, sim, DT); // 1 s: 40 % left
    expect(sim.vacuum).not.toContain(anchor);
    for (let n = 0; n < 40; n++) stepSim(s, sim, DT); // 5 s in all
    expect(sim.vacuum).toContain(anchor);
    const total = (sim.o2[anchor] + sim.co2[anchor]) / s.rooms()[0].cells.length;
    expect(total).toBeLessThan(VACUUM_KPA);
    expect(sim.log.some((e) => e.title === 'Room opened')).toBe(true);
    expect(sim.log.some((e) => e.title === 'Vacuum' && e.sev === 'danger')).toBe(true);
  });

  // Expected to fail until: Step 7: hull plating is removed; port to wall tiles
  it.skip('a breach and an open edge together lose 68 % per sim second', () => {
    const s = square();
    const edges = s.hullEdges();
    expect(edges.length).toBe(4);
    s.setPlate(edges[0], false); // open
    const sim = airAt(s, 21);
    sim.breaches = [edges[1]]; // plated, with a breach
    const anchor = s.rooms()[0].anchor;
    const before = sim.o2[anchor];
    stepSim(s, sim, DT);
    expect(sim.o2[anchor] / before).toBeCloseTo(Math.pow(1 - 0.68, DT), 9);
  });

  // Expected to fail until: Step 7: hull plating is removed; port to wall tiles
  it.skip('a plated room keeps its air', () => {
    const s = square();
    const anchor = s.rooms()[0].anchor;
    const sim = airAt(s, 21);
    const before = sim.o2[anchor];
    for (let n = 0; n < 40; n++) stepSim(s, sim, DT);
    expect(sim.o2[anchor]).toBeCloseTo(before, 9);
    expect(sim.vacuum).toEqual([]);
  });

  // Expected to fail until: Step 7: hull plating is removed; port to wall tiles
  it.skip('plating an open edge again seals it: the breach state and the open list follow', () => {
    const s = square();
    const open = s.hullEdges()[0];
    s.setPlate(open, false);
    expect(s.setPlate(open, true)).toBe(true);
    expect(s.openEdges()).toEqual([]);
    expect(s.setPlate(open, true)).toBe(false);
  });
});

describe('System Terminal with open plating', () => {
  function strip(withTerminal: boolean): { s: Ship; sim: SimState } {
    const s = new Ship();
    for (let j = 0; j < 3; j++) for (let i = 0; i < 20; i++) for (let d = 0; d < 4; d++) {
      s.setFloor(K(i, j, d), true);
      s.setCable(K(i, j, d), true);
      s.setPipe(K(i, j, d), true);
      s.setCo2Pipe(K(i, j, d), true);
    }
    expect(s.placeMachine(K(10, 1, 0), 'reaktor')).toBe(true);
    expect(s.placeMachine(K(14, 1, 0), 'kuehler')).toBe(true);
    expect(s.placeMachine(K(3, 0, 0), 'luftpumpe')).toBe(true);
    expect(s.placeMachine(K(6, 0, 0), 'o2tank')).toBe(true);
    expect(s.placeMachine(K(12, 0, 0), 'o2auslass')).toBe(true);
    if (withTerminal) expect(s.placeMachine(K(4, 0, 0), 'terminal')).toBe(true);
    expect(s.setPlate(s.hullEdges()[0], false)).toBe(true);
    const sim = airAt(s, 21);
    sim.water = 0;
    return { s, sim };
  }

  // Expected to fail until: Step 7: hull plating is removed; port to wall tiles
  it.skip('a working terminal keeps the tanks full while a room has open plating', () => {
    const { s, sim } = strip(true);
    const before = sim.tanks[K(6, 0, 0)];
    for (let n = 0; n < 200; n++) stepSim(s, sim, DT);
    expect(sim.tanks[K(6, 0, 0)]).toBe(before);
  });

  // Expected to fail until: Step 7: hull plating is removed; port to wall tiles
  it.skip('without a terminal the open room drains the tanks into the room', () => {
    const { s, sim } = strip(false);
    const before = sim.tanks[K(6, 0, 0)];
    for (let n = 0; n < 200; n++) stepSim(s, sim, DT);
    expect(sim.tanks[K(6, 0, 0)]).toBeLessThan(before);
  });
});

describe('saving the hull', () => {
  // Expected to fail until: Step 7: hull plating is removed; port to wall tiles
  it.skip('a version 12 save keeps which edges are open', () => {
    const s = square();
    const open = s.hullEdges()[0];
    s.setPlate(open, false);
    const loaded = Ship.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
    expect(loaded.openEdges()).toEqual([open]);
  });

  it('an older save (version 11, no hull) is refused', () => {
    const s = square();
    const data = JSON.parse(JSON.stringify(s.toJSON()));
    delete data.hull;
    data.version = 11;
    expect(() => Ship.fromJSON(data)).toThrow();
  });
});

describe('the example ship', () => {
  // Expected to fail until: Step 7: hull plating is removed; port to wall tiles
  it.skip('is fully plated: no room is exposed or in vacuum over a few game minutes', () => {
    const s = createDefaultShip();
    const sim = createSim(s);
    const exposed = new Set<string>();
    const vacuum = new Set<string>();
    for (let n = 0; n < 600; n++) {
      const rep = stepSim(s, sim, DT);
      rep.exposed.forEach((a) => exposed.add(a));
      rep.vacuum.forEach((a) => vacuum.add(a));
    }
    expect(s.openEdges()).toEqual([]);
    expect([...exposed]).toEqual([]);
    expect([...vacuum]).toEqual([]);
  }, 60_000);
});
