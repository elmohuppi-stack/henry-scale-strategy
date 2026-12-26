import { describe, expect, it } from 'vitest';
import { createDefaultShip } from './helpers/exampleShip';
import { createSim, DT, stepSim, syncSim, type SimState } from '../src/sim/world';
import { applyGulps } from '../src/sim/air';
import { seeded } from '../src/sim/rng';
import { canStep, type Walkable } from '../src/sim/path';
import { cellKey, edgeKey, parseCell, squareNeighbors } from '../src/sim/grid';
import { condition, inVacuum, unsafeCells, vacuumSeverity } from '../src/sim/crew';
import { DECOMP_PER_S, DECOMP_RECOVER_PER_S, LOW_PRESSURE_KPA } from '../src/sim/constants';
import type { Ship } from '../src/sim/ship';

/** A room's air at `kpa` total pressure (all O2, no CO2). */
function setAir(ship: Ship, sim: SimState, cell: string, kpa: number): void {
  const room = ship.roomAt(cell);
  if (!room) throw new Error('no room at ' + cell);
  sim.o2[room.anchor] = kpa * room.cells.length;
  sim.co2[room.anchor] = 0;
}

function setup() {
  const ship = createDefaultShip();
  const sim = createSim(ship, seeded(7));
  syncSim(ship, sim);
  stepSim(ship, sim, DT); // power first
  const c = sim.crew[0];
  return { ship, sim, c };
}

/** Two adjacent floor triangles with a plain edge between them. */
/** Two neighboring squares (anchors) and the side between them (overhaul step 4: crew move across sides). */
function pair(ship: Ship): [string, string, string] {
  for (const a of ship.floor) {
    const [i, j, d] = parseCell(a);
    if (d !== 0) continue;
    for (const [ni, nj] of squareNeighbors(i, j)) {
      const b = cellKey(ni, nj, 0);
      const edge = edgeKey(i, j, 0, 2);
      if (ship.floor.has(b) && !ship.wallOnEdge(edge)) return [a, b, edge];
    }
  }
  throw new Error('no adjacent pair');
}

const walk = (over: Partial<Walkable>): Walkable => ({ closedDoors: new Set(), occ: new Map(), ...over });

describe('unsafe air (SM6 phase 5)', () => {
  it('severity is 1 in vacuum, half at 5 kPa, and 0 from the low-pressure limit up', () => {
    const { ship, sim, c } = setup();
    setAir(ship, sim, c.cell, 0);
    expect(vacuumSeverity(ship, sim, c.cell)).toBe(1);
    setAir(ship, sim, c.cell, 5);
    expect(vacuumSeverity(ship, sim, c.cell)).toBeCloseTo(0.5, 6);
    setAir(ship, sim, c.cell, LOW_PRESSURE_KPA);
    expect(vacuumSeverity(ship, sim, c.cell)).toBe(0);
  });

  it('unsafe cells are the triangles of rooms below the limit', () => {
    const { ship, sim, c } = setup();
    setAir(ship, sim, c.cell, 4);
    expect(unsafeCells(ship, sim).has(c.cell)).toBe(true);
    setAir(ship, sim, c.cell, 20);
    expect(unsafeCells(ship, sim).has(c.cell)).toBe(false);
  });

  it('a room in vacuum is in vacuum; a normal room is not', () => {
    const { ship, sim, c } = setup();
    setAir(ship, sim, c.cell, 0);
    expect(inVacuum(ship, sim, c.cell)).toBe(true);
    setAir(ship, sim, c.cell, 20);
    expect(inVacuum(ship, sim, c.cell)).toBe(false);
  });
});

describe('moving through unsafe air (SM6 phase 5)', () => {
  it('unsuited crew may not enter unsafe air from safe air; suited crew may', () => {
    const ship = createDefaultShip();
    const [a, b, e] = pair(ship);
    expect(canStep(ship, a, b, e, walk({ unsafe: new Set([b]) }))).toBe(false);
    expect(canStep(ship, a, b, e, walk({ unsafe: new Set([b]), suited: true }))).toBe(true);
  });

  it('unsuited crew may leave unsafe air through a closed door, but not come in through one', () => {
    const ship = createDefaultShip();
    const [a, b, e] = pair(ship);
    const closed = new Set([e]);
    expect(canStep(ship, a, b, e, walk({ closedDoors: closed, unsafe: new Set([a]) }))).toBe(true);
    expect(canStep(ship, a, b, e, walk({ closedDoors: closed, unsafe: new Set([b]) }))).toBe(false);
    expect(canStep(ship, a, b, e, walk({ closedDoors: closed, unsafe: new Set() }))).toBe(false);
    expect(canStep(ship, a, b, e, walk({ closedDoors: closed, unsafe: new Set([a, b]) }))).toBe(false);
  });

  it('suited crew pass closed doors both ways', () => {
    const ship = createDefaultShip();
    const [a, b, e] = pair(ship);
    expect(canStep(ship, a, b, e, walk({ closedDoors: new Set([e]), unsafe: new Set(), suited: true }))).toBe(true);
  });

  it('without unsafe air a closed door still blocks', () => {
    const ship = createDefaultShip();
    const [a, b, e] = pair(ship);
    expect(canStep(ship, a, b, e, walk({ closedDoors: new Set([e]) }))).toBe(false);
  });

  it('applying a gulp moves gas from the higher-pressure room to the lower one', () => {
    const { ship, sim, c } = setup();
    const from = ship.roomAt(c.cell)!;
    const other = ship.rooms().find((r) => r.anchor !== from.anchor)!;
    sim.o2[from.anchor] = 10 * from.cells.length;
    sim.o2[other.anchor] = 0;
    applyGulps(ship, sim, [{ edge: 'x', from: c.cell, to: other.cells[0] }]);
    expect(sim.o2[other.anchor]).toBeGreaterThan(0);
    expect(sim.o2[from.anchor]).toBeLessThan(10 * from.cells.length);
  });
});

describe('decompression and suffocation in vacuum (SM6 phase 5)', () => {
  it('decompression rises at the full rate in vacuum and the lungs are hurt', () => {
    const { ship, sim, c } = setup();
    setAir(ship, sim, c.cell, 0);
    stepSim(ship, sim, DT);
    expect(condition(c, 'decompression')).toBeCloseTo(DECOMP_PER_S * DT, 9);
    expect(c.body.lung_l.health).toBeLessThan(1);
    expect(c.body.lung_l.cause).toBe('vacuum');
  });

  it('suffocation does not rise in vacuum, where decompression covers it', () => {
    const { ship, sim, c } = setup();
    setAir(ship, sim, c.cell, 0);
    for (let n = 0; n < 5; n++) {
      setAir(ship, sim, c.cell, 0);
      stepSim(ship, sim, DT);
    }
    expect(condition(c, 'suffocation')).toBe(0);
  });

  it('decompression falls back in safe air', () => {
    const { ship, sim, c } = setup();
    setAir(ship, sim, c.cell, 0);
    stepSim(ship, sim, DT);
    const before = condition(c, 'decompression');
    setAir(ship, sim, c.cell, 20);
    stepSim(ship, sim, DT);
    expect(condition(c, 'decompression')).toBeCloseTo(before - DECOMP_RECOVER_PER_S * DT, 9);
  });

  it('an unsuited crew member in vacuum leaves the room', () => {
    const { ship, sim, c } = setup();
    const start = ship.roomAt(c.cell)!.anchor;
    for (let n = 0; n < 60; n++) {
      // Keep the room the crew started in in vacuum (the crew walks out of it)
      setAir(ship, sim, c.cell, 0);
      stepSim(ship, sim, DT);
      if (ship.roomAt(c.cell)?.anchor !== start) break;
    }
    expect(ship.roomAt(c.cell)?.anchor).not.toBe(start);
  });

  it('a corpse in a vacuum room does not decay, a corpse in safe air does', () => {
    const { ship, sim, c } = setup();
    const safe = ship.rooms().find((r) => r.anchor !== ship.roomAt(c.cell)!.anchor)!;
    sim.corpses.push({ id: 90, name: 'Vacuum', cell: c.cell, age: 0 });
    sim.corpses.push({ id: 91, name: 'Air', cell: safe.cells[0], age: 0 });
    setAir(ship, sim, safe.cells[0], 20);
    for (let n = 0; n < 5; n++) {
      setAir(ship, sim, c.cell, 0);
      setAir(ship, sim, safe.cells[0], 20);
      stepSim(ship, sim, DT);
    }
    expect(sim.corpses.find((k) => k.id === 90)!.age).toBe(0);
    expect(sim.corpses.find((k) => k.id === 91)!.age).toBeGreaterThan(0);
  });

  it('a crew member with no worn gear is unsuited and decompresses', () => {
    const { ship, sim, c } = setup();
    setAir(ship, sim, c.cell, 0);
    stepSim(ship, sim, DT);
    expect(condition(c, 'decompression')).toBeGreaterThan(0);
  });
});
