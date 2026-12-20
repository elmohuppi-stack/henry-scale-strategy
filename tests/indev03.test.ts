import { describe, expect, it } from 'vitest';
import { cellKey, edgeKey } from '../src/sim/grid';
import { MACHINES, machineCells } from '../src/sim/machines';
import { Ship, type ShipData } from '../src/sim/ship';
import { breachRandom, createSim, DT, type SimState, stepSim, syncSim } from '../src/sim/world';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);

/** Strip of floor (cols × rows squares) with cables and pipes on all triangles. No walls. */
function patch(cols = 60, rows = 5): Ship {
  const s = new Ship();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      for (let d = 0; d < 4; d++) {
        s.setFloor(K(i, j, d), true);
        s.setCable(K(i, j, d), true);
        s.setPipe(K(i, j, d), true);
      }
    }
  }
  return s;
}

/** Cuts (or restores) all cables of one column of squares. */
function cutColumn(s: Ship, i: number, rows: number, on: boolean): void {
  for (let j = 0; j < rows; j++) for (let d = 0; d < 4; d++) s.setCable(K(i, j, d), on);
}

function run(ship: Ship, sim: SimState, n: number) {
  let rep = stepSim(ship, sim, DT);
  for (let i = 1; i < n; i++) rep = stepSim(ship, sim, DT);
  return rep;
}

describe('M2: rotation and states', () => {
  it('rotation changes the facing but not the footprint', () => {
    const s = patch();
    expect(s.placeMachine(K(30, 2, 0), 'triebwerk')).toBe(true);
    const m = s.machineAt(K(30, 2, 0))!;
    const cellsBefore = [...m.cells].sort();
    expect(s.setFacing(m.anchor, 1)).toBe(true);
    expect(s.setFacing(m.anchor, 9)).toBe(false); // 9 mod 8 = 1, already set
    expect(s.setFacing(m.anchor, 8)).toBe(true); // 8 mod 8 = 0
    expect(s.machineAt(K(30, 2, 0))!.facing).toBe(0);
    expect([...s.machineAt(K(30, 2, 0))!.cells].sort()).toEqual(cellsBefore);
  });

  it('every machine type has a footprint with its anchor', () => {
    for (const type of Object.keys(MACHINES)) {
      const cells = machineCells(type, K(30, 2, 0));
      expect(cells, type).toContain(K(30, 2, 0));
      expect(cells.length, type).toBeGreaterThanOrEqual(4);
      expect(cells.length, type).toBeLessThanOrEqual(40);
    }
  });

  it('state and facing are kept in format v4', () => {
    const s = patch();
    s.placeMachine(K(30, 2, 0), 'reaktor');
    s.setState(K(30, 2, 0), 'aus');
    s.setFacing(K(30, 2, 0), 2);
    const data = JSON.parse(JSON.stringify(s.toJSON())) as ShipData;
    expect(data.version).toBe(8);
    const back = Ship.fromJSON(data);
    expect(back.machineAt(K(30, 2, 0))!.state).toBe('aus');
    expect(back.machineAt(K(30, 2, 0))!.facing).toBe(2);
    expect(back.cables.size).toBe(s.cables.size);
  });
});

describe('M3: power', () => {
  function reactorSetup(withCooler: boolean): Ship {
    const s = patch();
    expect(s.placeMachine(K(10, 2, 0), 'reaktor')).toBe(true);
    if (withCooler) expect(s.placeMachine(K(27, 2, 0), 'kuehler')).toBe(true);
    expect(s.placeMachine(K(40, 2, 0), 'konsole')).toBe(true);
    return s;
  }

  it('reactor with cooling powers the consumers', () => {
    const s = reactorSetup(true);
    const sim = createSim(s);
    const rep = run(s, sim, 5);
    expect(rep.supplyMW).toBeGreaterThan(0);
    expect(rep.powered.has(K(40, 2, 0))).toBe(true);
    expect(rep.unpowered.size).toBe(0);
  });

  it('reactor without cooling in its room supplies no power', () => {
    const s = reactorSetup(false);
    const sim = createSim(s);
    const rep = run(s, sim, 5);
    expect(rep.supplyMW).toBe(0);
    expect(rep.unpowered.has(K(40, 2, 0))).toBe(true);
    expect(rep.warnings.some((w) => w.includes('cooling loop'))).toBe(true);
  });

  it('cut cable: the rooms behind it lose power', () => {
    const s = reactorSetup(true);
    cutColumn(s, 30, 5, false);
    const sim = createSim(s);
    const rep = run(s, sim, 5);
    expect(rep.unpowered.has(K(40, 2, 0))).toBe(true);
    expect(rep.powered.has(K(40, 2, 0))).toBe(false);
    // After repair the circuit is closed again
    cutColumn(s, 30, 5, true);
    const rep2 = run(s, sim, 5);
    expect(rep2.powered.has(K(40, 2, 0))).toBe(true);
  });

  it('when power is short, the machine with the highest priority number is shut off first', () => {
    const s = patch();
    expect(s.placeMachine(K(10, 2, 0), 'reaktor')).toBe(true);
    expect(s.placeMachine(K(18, 2, 0), 'kuehler')).toBe(true);
    // Three engines (35 MW each when active) push demand above 120 MW.
    for (const c of [3, 46, 52]) expect(s.placeMachine(K(c, 2, 0), 'triebwerk')).toBe(true);
    for (const c of [3, 46, 52]) s.setState(K(c, 2, 0), 'aktiv');
    expect(s.placeMachine(K(33, 2, 0), 'labor')).toBe(true);
    s.setState(K(33, 2, 0), 'aktiv');
    expect(s.placeMachine(K(24, 2, 0), 'konsole')).toBe(true);
    s.setState(K(24, 2, 0), 'aktiv');
    const rep = run(s, createSim(s), 3);
    expect(rep.demandMW).toBeLessThanOrEqual(120 + 1e-6);
    expect(rep.unpowered.has(K(33, 2, 0))).toBe(true); // Lab (priority 4) drops first
    expect(rep.powered.has(K(24, 2, 0))).toBe(true); // Console (priority 2) stays
  });

  it('a battery bridges the shortfall until it is empty', () => {
    const s = patch();
    expect(s.placeMachine(K(40, 2, 0), 'konsole')).toBe(true);
    s.setState(K(40, 2, 0), 'aktiv');
    expect(s.placeMachine(K(20, 2, 0), 'batterie')).toBe(true);
    const sim = createSim(s);
    sim.charge[K(20, 2, 0)] = 200;
    expect(run(s, sim, 1).powered.has(K(40, 2, 0))).toBe(true);
    // Console active: 10 MW. 200 MWs last 20 s = 200 steps at 0.1 s. Afterwards the battery is empty.
    const rep = run(s, sim, 260);
    expect(rep.unpowered.has(K(40, 2, 0))).toBe(true);
    expect(sim.charge[K(20, 2, 0)]).toBeLessThan(1e-6);
  });
});

/** Nine bunks in row j: the crew lives on the ship and uses air, water and food (crew only exists on bunks). */
function crewBunks(s: Ship, j: number): void {
  for (let i = 0; i < 9; i++) expect(s.placeMachine(K(i, j, 0), 'koje')).toBe(true);
}

describe('M4: air, water, food', { timeout: 20000 }, () => {
  it('algae with power and an outlet produce oxygen; without algae the air drops', () => {
    const none = patch();
    crewBunks(none, 0);
    const simNone = createSim(none);
    for (const k of Object.keys(simNone.air)) simNone.air[k] = 50;
    run(none, simNone, 600); // one day
    const avgNone = Object.values(simNone.air).reduce((a, b) => a + b, 0) / Object.keys(simNone.air).length;

    const some = patch();
    crewBunks(some, 0);
    expect(some.placeMachine(K(10, 2, 0), 'reaktor')).toBe(true);
    expect(some.placeMachine(K(27, 2, 0), 'kuehler')).toBe(true);
    for (const c of [40, 46, 52, 58]) expect(some.placeMachine(K(c, 2, 0), 'algentank')).toBe(true);
    expect(some.placeMachine(K(30, 2, 0), 'o2auslass')).toBe(true);
    const simSome = createSim(some);
    for (const k of Object.keys(simSome.air)) simSome.air[k] = 50;
    run(some, simSome, 600);
    const avgSome = Object.values(simSome.air).reduce((a, b) => a + b, 0) / Object.keys(simSome.air).length;

    expect(avgNone).toBeLessThan(50);
    expect(avgSome).toBeGreaterThan(avgNone + 4);
  });

  it('water recycling saves water', () => {
    const scenario = (withRecycler: boolean) => {
      const s = patch();
      crewBunks(s, 0);
      expect(s.placeMachine(K(10, 2, 0), 'reaktor')).toBe(true);
      expect(s.placeMachine(K(27, 2, 0), 'kuehler')).toBe(true);
      if (withRecycler) {
        expect(s.placeMachine(K(45, 2, 0), 'aufbereiter')).toBe(true);
        s.setState(K(45, 2, 0), 'aktiv');
      }
      const sim = createSim(s);
      run(s, sim, 600);
      return sim.water;
    };
    expect(scenario(true)).toBeGreaterThan(scenario(false));
  });

  it('a door closes under a large pressure difference', () => {
    const s = patch(20, 5);
    // Wall between square columns 10 and 11 (the right side of square 10 in each row)
    for (let j = 0; j < 5; j++) {
      if (j === 2) continue;
      s.setWall(edgeKey(10, j, 1, 2), true);
    }
    s.setDoor(edgeKey(10, 2, 1, 2), true);
    const sim = createSim(s);
    for (const k of Object.keys(sim.air)) {
      const [i] = k.split(',').map(Number);
      sim.air[k] = i <= 10 ? 100 : 0;
    }
    const rep = stepSim(s, sim, DT);
    expect(rep.closedDoors).toBeGreaterThan(0);
    expect(sim.air[K(11, 2, 3)]).toBeLessThan(1);
  });

  it('a breach lowers the air in the ship', () => {
    const base = patch(20, 5);
    // No algae, start at 100 %: consumption only
    const a = createSim(base);
    run(base, a, 300);
    const avgA = Object.values(a.air).reduce((x, y) => x + y, 0) / Object.keys(a.air).length;

    const leak = patch(20, 5);
    const b = createSim(leak);
    const edge = breachRandom(leak, b, () => 0);
    expect(edge).not.toBeNull();
    run(leak, b, 300);
    syncSim(leak, b);
    const avgB = Object.values(b.air).reduce((x, y) => x + y, 0) / Object.keys(b.air).length;
    expect(avgB).toBeLessThan(avgA);
  });
});
