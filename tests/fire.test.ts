// Fire (SM6 phase 10): the unit checks of docs/SM6/p10-fire.md §9 that run in the simulation.
import { describe, expect, it } from 'vitest';
import { createDefaultShip } from './helpers/exampleShip';
import { createSim, DT, stepSim, syncSim } from '../src/sim/world';
import { seeded } from '../src/sim/rng';
import { closedDoorSet } from '../src/sim/air';
import { fireJobs, fireStep } from '../src/sim/fire';
import { cellKey, edgeCells, edgeKey, EDGE_INDICES, neighbor, parseCell } from '../src/sim/grid';
import { O2_STANDARD } from '../src/sim/constants';
import { OUTER_PARTS } from '../src/sim/body';

function setup() {
  const ship = createDefaultShip();
  const sim = createSim(ship, seeded(7));
  syncSim(ship, sim);
  stepSim(ship, sim, DT);
  return { ship, sim };
}

/** Sets a room to standard air (kPa per triangle times its size, the sim's storage). */
function standardAir(ship: ReturnType<typeof setup>['ship'], sim: ReturnType<typeof setup>['sim'], anchor: string): void {
  const room = ship.rooms().find((r) => r.anchor === anchor)!;
  sim.o2[anchor] = O2_STANDARD * room.cells.length;
  sim.co2[anchor] = 0.5 * room.cells.length;
}

/** The neighbour of a triangle across an edge, and the edge key. */
function across(k: string, e: (typeof EDGE_INDICES)[number]): [string, string] {
  const [i, j, d] = parseCell(k);
  return [cellKey(...neighbor(i, j, d, e)), edgeKey(i, j, d, e)];
}

describe('fire (SM6 phase 10)', () => {
  it('a fire grows in a room with standard air, and eats O2 into CO2 (check 1)', () => {
    const { ship, sim } = setup();
    const room = ship.rooms()[0];
    standardAir(ship, sim, room.anchor);
    const k = room.cells[0];
    sim.fire = { [k]: 0.3 };
    const o2Before = sim.o2[room.anchor];
    const co2Before = sim.co2[room.anchor];
    for (let i = 0; i < 200; i++) fireStep(ship, sim, 0.1, new Set());
    expect(sim.fire[k]).toBeGreaterThan(0.9);
    expect(sim.o2[room.anchor]).toBeLessThan(o2Before);
    expect(sim.co2[room.anchor]).toBeGreaterThan(co2Before);
  });

  it('fire does not spread into a wall tile (check 2)', () => {
    const { ship, sim } = setup();
    // A floor triangle with a wall tile on one of its edges (triangle-tiles: walls are triangles, not edges)
    let found: { k: string; nk: string } | null = null;
    for (const k of ship.floor) {
      for (const e of EDGE_INDICES) {
        const [nk] = across(k, e);
        if (ship.wallTiles.has(nk)) { found = { k, nk }; break; }
      }
      if (found) break;
    }
    expect(found).not.toBeNull();
    const room = ship.roomAt(found!.k)!;
    standardAir(ship, sim, room.anchor);
    sim.fire = { [found!.k]: 1 };
    for (let i = 0; i < 400; i++) fireStep(ship, sim, 0.1, new Set());
    expect(sim.fire[found!.nk]).toBeUndefined();
  });

  it('a sealed room keeps its doors closed, so the fire stays in (check 2)', () => {
    const { ship, sim } = setup();
    const room = ship.rooms()[1];
    ship.setSealed(room.anchor, true);
    expect(ship.sealedRooms.has(room.anchor)).toBe(true);
    // Every door of the room is closed while it is sealed
    const doorRooms: [string, string, string][] = [];
    for (const e of ship.outlines().doors) {
      const [p, q] = edgeCells(e);
      const a = ship.roomAt(cellKey(...p))?.anchor, b = ship.roomAt(cellKey(...q))?.anchor;
      if (a && b) doorRooms.push([e, a, b]);
    }
    const closed = closedDoorSet(doorRooms, sim, ship);
    for (const [e, a, b] of doorRooms) if (a === room.anchor || b === room.anchor) expect(closed.has(e)).toBe(true);
    ship.setSealed(room.anchor, false);
    expect(ship.sealedRooms.has(room.anchor)).toBe(false);
  });

  it('venting a room with an emergency vent puts its fire out (check 4)', () => {
    const { ship, sim } = setup();
    // A triangle with an outer edge, in a room with no machine on it, for the vent
    const k = [...ship.floor].find((t) => ship.machineProblem(t, 'notventil') === null && ship.roomAt(t) && ship.roomAt(t)!.cells.length > 4)!;
    const before = new Set(ship.machineList().filter((m) => m.type === 'notventil').map((m) => m.anchor));
    expect(ship.placeMachine(k, 'notventil')).toBe(true);
    const vent = ship.machineList().find((m) => m.type === 'notventil' && !before.has(m.anchor))!.anchor;
    const room = ship.roomAt(k)!;
    standardAir(ship, sim, room.anchor);
    sim.fire = { [room.cells[0]]: 1, [room.cells[1]]: 1 };
    // The vent needs power, which comes from the cable network; this test gives it power directly
    expect(ship.setVent(vent, true)).toBe(true);
    sim.powered = new Set([vent]);
    fireStep(ship, sim, DT, new Set());
    expect(room.cells.some((c) => (sim.fire[c] ?? 0) > 0)).toBe(false);
  });

  it('a vent must stand against the outer hull', () => {
    const { ship } = setup();
    const inner = [...ship.floor].find((t) => ship.machineProblem(t, 'notventil') === 'Must stand against the outer hull.');
    expect(inner).toBeDefined();
  });

  it('extinguish jobs put out a small fire the firefighters can reach (check 5)', () => {
    const { ship, sim } = setup();
    const room = ship.rooms().find((r) => r.cells.length >= 6)!;
    standardAir(ship, sim, room.anchor);
    const k = room.cells[0];
    // Below the avoid level, so the crew can walk in and fight it
    sim.fire = { [k]: 0.25 };
    fireJobs(ship, sim, sim.jobs);
    expect(sim.jobs.some((j) => j.kind === 'extinguish')).toBe(true);
    let steps = 0;
    while (sim.fire[k] !== undefined && steps < 3000) {
      stepSim(ship, sim, DT);
      steps++;
    }
    expect(sim.fire[k]).toBeUndefined();
    // The job is dropped at the next step, once its room has no fire left
    stepSim(ship, sim, DT);
    expect(sim.jobs.some((j) => j.kind === 'extinguish')).toBe(false);
  });

  it('a crew member on a burning triangle is burned once per sim second (check 6)', () => {
    const { ship, sim } = setup();
    const c = sim.crew[1];
    const k = c.cell;
    const room = ship.roomAt(k)!;
    standardAir(ship, sim, room.anchor);
    sim.fire = { [k]: 1 };
    const before = OUTER_PARTS.reduce((s, p) => s + c.body[p].health, 0);
    for (let i = 0; i < 30; i++) fireStep(ship, sim, 0.1, new Set());
    const after = OUTER_PARTS.reduce((s, p) => s + c.body[p].health, 0);
    expect(after).toBeLessThan(before);
    expect(sim.burnedNow).toContain(c.id);
  });

  it('a tank at condition 0 in a fire releases its gas into the room (check 7)', () => {
    const { ship, sim } = setup();
    const tank = ship.machineList().find((m) => m.type === 'o2tank')!;
    const room = ship.roomAt(tank.anchor)!;
    standardAir(ship, sim, room.anchor);
    sim.tanks[tank.anchor] = 500;
    ship.setCondition(tank.anchor, 0.001);
    sim.fire = { [tank.cells[0]]: 1 };
    const o2Before = sim.o2[room.anchor];
    fireStep(ship, sim, 0.1, new Set());
    expect(sim.tanks[tank.anchor]).toBe(0);
    expect(sim.o2[room.anchor]).toBeGreaterThan(o2Before);
  });

});
