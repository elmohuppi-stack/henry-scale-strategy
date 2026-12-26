import { describe, expect, it } from 'vitest';
import { cellKey, EDGE_INDICES, edgeKey, neighbor, parseCell } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { breachRandom, createSim, DT, stepSim, syncSim, type SimState } from '../src/sim/world';
import { emptyAir, levelOf, syncGas } from '../src/sim/air';
import { CO2_STANDARD, DAY_SECONDS, O2_STANDARD, RESP_QUOTIENT } from '../src/sim/constants';
import { condition, migrateConditions, newMember } from '../src/sim/crew';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);

/** Strip of floor with cables and both pipe networks on every triangle, closed by a ring of wall squares (one room). */
function patch(cols = 60, rows = 3): Ship {
  const s = new Ship();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      for (let d = 0; d < 4; d++) {
        s.setFloor(K(i, j, d), true);
        s.setCable(K(i, j, d), true);
        s.setPipe(K(i, j, d), true);
        s.setCo2Pipe(K(i, j, d), true);
      }
    }
  }
  // Floor is not plated by itself (triangle-tiles): wall the squares around the strip
  for (let j = -1; j <= rows; j++) {
    for (let i = -1; i <= cols; i++) {
      if (i >= 0 && i < cols && j >= 0 && j < rows) continue;
      for (let d = 0; d < 4; d++) s.setWallTile(K(i, j, d), true);
    }
  }
  return s;
}

/** Power for everything on the strip: a reactor and its cooling loop. */
function power(s: Ship): void {
  expect(s.placeMachine(K(10, 1, 0), 'reaktor')).toBe(true);
  expect(s.placeMachine(K(14, 1, 0), 'kuehler')).toBe(true);
}

/** Walls off every edge between column `col - 1` and column `col`, with one door at `doorRow`. */
function wallColumn(s: Ship, col: number, doorRow: number): void {
  let first = true;
  for (const k of [...s.floor]) {
    const [i, j, d] = parseCell(k);
    if (i !== col - 1) continue;
    for (const e of EDGE_INDICES) {
      const n = cellKey(...neighbor(i, j, d, e));
      if (!s.floor.has(n) || parseCell(n)[0] !== col) continue;
      const ek = edgeKey(i, j, d, e);
      s.setWall(ek, true);
      if (first && j === doorRow) { s.setDoor(ek, true); first = false; }
    }
  }
}

function run(s: Ship, sim: SimState, steps: number) {
  let rep = stepSim(s, sim, DT);
  for (let n = 1; n < steps; n++) rep = stepSim(s, sim, DT);
  return rep;
}

function setLevel(s: Ship, sim: SimState, cell: string, gas: 'o2' | 'co2', level: number): void {
  syncSim(s, sim);
  const room = s.roomAt(cell)!;
  sim[gas][room.anchor] = level * room.cells.length;
}

function levelAtCell(s: Ship, sim: SimState, cell: string, gas: 'o2' | 'co2'): number {
  const room = s.roomAt(cell)!;
  return levelOf(sim, gas, room.anchor, room.cells.length);
}

function total(sim: SimState, gas: 'o2' | 'co2'): number {
  const rooms = Object.values(sim[gas]).reduce((a, b) => a + b, 0);
  const tanks = gas === 'o2'
    ? Object.entries(sim.tanks).filter(([a]) => sim.tankGas[a] === 'o2').reduce((a, [, v]) => a + v, 0)
    : Object.entries(sim.tanks).filter(([a]) => sim.tankGas[a] === 'co2').reduce((a, [, v]) => a + v, 0);
  return rooms + tanks;
}

describe('gas per closed room', () => {
  it('a sealed ship keeps its gas: nothing appears or vanishes between tanks and rooms', () => {
    const s = patch(20, 3);
    power(s);
    expect(s.placeMachine(K(3, 0, 0), 'luftpumpe')).toBe(true);
    expect(s.placeMachine(K(6, 0, 0), 'o2tank')).toBe(true);
    expect(s.placeMachine(K(7, 0, 0), 'co2tank')).toBe(true);
    expect(s.placeMachine(K(12, 0, 0), 'o2auslass')).toBe(true);
    expect(s.placeMachine(K(15, 0, 0), 'co2ansaug')).toBe(true);
    const sim = createSim(s);
    sim.crew.length = 0;
    sim.water = 0; // no algae in this test
    syncSim(s, sim);
    setLevel(s, sim, K(12, 0, 0), 'o2', 15);
    setLevel(s, sim, K(15, 0, 0), 'co2', 4);
    const o2Before = total(sim, 'o2');
    const co2Before = total(sim, 'co2');
    run(s, sim, 200);
    expect(total(sim, 'o2')).toBeCloseTo(o2Before, 6);
    expect(total(sim, 'co2')).toBeCloseTo(co2Before, 6);
  });

  // Expected to fail until: Step 7: full-square walls remove floor; gas in the square is lost
  it.skip('splitting a room with a wall keeps the gas that was in it', () => {
    const s = patch(20, 2);
    const sim = createSim(s);
    sim.crew.length = 0;
    setLevel(s, sim, K(5, 0, 0), 'o2', 30);
    const before = total(sim, 'o2');
    wallColumn(s, 10, 0);
    syncGas(s, sim);
    expect(total(sim, 'o2')).toBeCloseTo(before, 6);
  });

  it('a crew member breathes O2 out of the room and puts RESP_QUOTIENT times as much CO2 back', () => {
    const s = patch(8, 2);
    const sim = createSim(s, () => 0.5);
    sim.crew.length = 0;
    sim.water = 0;
    const room = s.roomAt(K(3, 0, 0))!;
    const before = (sim.o2[room.anchor] ?? 0);
    const co2Before = (sim.co2[room.anchor] ?? 0);
    // One crew member standing still (added by hand, awake, no bunk)
    sim.crew.push(newMember(1, 'T', K(3, 0, 0), null));
    run(s, sim, Math.round(DAY_SECONDS / DT)); // one game day
    const used = before - (sim.o2[room.anchor] ?? 0);
    expect(used).toBeGreaterThan(0.4 * 120);
    expect(used).toBeLessThan(1.6 * 120);
    expect((sim.co2[room.anchor] ?? 0) - co2Before).toBeCloseTo(RESP_QUOTIENT * used, 1);
  });
});

describe('algae, vents and tanks', () => {
  it('algae turn CO2 into O2 one for one in their own room, and need CO2 and water', () => {
    const s = patch(60, 3);
    power(s);
    expect(s.placeMachine(K(40, 1, 0), 'algentank')).toBe(true);
    const sim = createSim(s);
    sim.crew.length = 0;
    setLevel(s, sim, K(40, 1, 0), 'co2', 2);
    setLevel(s, sim, K(40, 1, 0), 'o2', 21);
    const room = s.roomAt(K(40, 1, 0))!;
    const co2Before = sim.co2[room.anchor], o2Before = sim.o2[room.anchor];
    run(s, sim, 60);
    const drop = co2Before - sim.co2[room.anchor];
    expect(drop).toBeGreaterThan(0);
    expect(sim.o2[room.anchor] - o2Before).toBeCloseTo(drop, 6);
  });

  it('without CO2 or without water the algae make no oxygen', () => {
    const s = patch(60, 3);
    power(s);
    expect(s.placeMachine(K(40, 1, 0), 'algentank')).toBe(true);
    const sim = createSim(s);
    sim.crew.length = 0;
    setLevel(s, sim, K(40, 1, 0), 'co2', 0);
    setLevel(s, sim, K(40, 1, 0), 'o2', 21);
    const room = s.roomAt(K(40, 1, 0))!;
    const o2Before = sim.o2[room.anchor];
    const rep = run(s, sim, 30);
    expect(sim.o2[room.anchor]).toBeCloseTo(o2Before, 6);
    expect(rep.issues.get(K(40, 1, 0))?.text).toContain('CO2');
  });

  it('vents do nothing without a powered air pump on their pipes', () => {
    const s = patch(60, 3);
    power(s);
    expect(s.placeMachine(K(30, 1, 0), 'o2auslass')).toBe(true);
    expect(s.placeMachine(K(6, 0, 0), 'o2tank')).toBe(true);
    const sim = createSim(s);
    sim.crew.length = 0;
    setLevel(s, sim, K(30, 1, 0), 'o2', 15);
    const before = levelAtCell(s, sim, K(5, 1, 0), 'o2');
    const rep = run(s, sim, 50);
    expect(levelAtCell(s, sim, K(5, 1, 0), 'o2')).toBeCloseTo(before, 6);
    expect(rep.issues.get(K(30, 1, 0))?.text).toContain('air pump');
  });

  it('an O2 outlet fills a low room from the tanks, then stops (hysteresis)', () => {
    const s = patch(12, 3);
    expect(s.placeMachine(K(3, 1, 0), 'reaktor')).toBe(true);
    expect(s.placeMachine(K(7, 1, 0), 'kuehler')).toBe(true);
    expect(s.placeMachine(K(10, 0, 0), 'luftpumpe')).toBe(true);
    expect(s.placeMachine(K(0, 0, 0), 'o2tank')).toBe(true);
    expect(s.placeMachine(K(5, 1, 0), 'o2auslass')).toBe(true);
    const sim = createSim(s);
    sim.crew.length = 0;
    setLevel(s, sim, K(5, 1, 0), 'o2', 15);
    const tankBefore = Object.values(sim.tanks).reduce((a, b) => a + b, 0);
    run(s, sim, 200);
    const level = levelAtCell(s, sim, K(5, 1, 0), 'o2');
    expect(level).toBeGreaterThan(O2_STANDARD - 0.5);
    expect(level).toBeLessThan(O2_STANDARD + 2);
    expect(Object.values(sim.tanks).reduce((a, b) => a + b, 0)).toBeLessThan(tankBefore);
  });

  it('a CO2 intake empties a room with too much CO2 into the CO2 tanks', () => {
    const s = patch(60, 3);
    power(s);
    expect(s.placeMachine(K(45, 1, 0), 'luftpumpe')).toBe(true);
    expect(s.placeMachine(K(7, 0, 0), 'co2tank')).toBe(true);
    expect(s.placeMachine(K(30, 1, 0), 'co2ansaug')).toBe(true);
    const sim = createSim(s);
    sim.crew.length = 0;
    setLevel(s, sim, K(30, 1, 0), 'co2', 3);
    const tankBefore = Object.values(sim.tanks).reduce((a, b) => a + b, 0);
    run(s, sim, 200);
    expect(levelAtCell(s, sim, K(30, 1, 0), 'co2')).toBeLessThan(0.6);
    expect(Object.values(sim.tanks).reduce((a, b) => a + b, 0)).toBeGreaterThan(tankBefore);
  });

  it('two rooms short of O2 share a tank that holds too little: the tank gives out what it has', () => {
    const s = patch(60, 3);
    power(s);
    expect(s.placeMachine(K(45, 1, 0), 'luftpumpe')).toBe(true);
    expect(s.placeMachine(K(6, 0, 0), 'o2tank')).toBe(true);
    expect(s.placeMachine(K(30, 1, 0), 'o2auslass')).toBe(true);
    expect(s.placeMachine(K(50, 1, 0), 'o2auslass')).toBe(true);
    const sim = createSim(s);
    sim.crew.length = 0;
    const tank = Object.keys(sim.tanks)[0];
    sim.tanks[tank] = 10;
    const o2Rooms = () => Object.values(sim.o2).reduce((a, b) => a + b, 0);
    setLevel(s, sim, K(30, 1, 0), 'o2', 5);
    const roomsBefore = o2Rooms();
    run(s, sim, 1);
    expect(o2Rooms() - roomsBefore).toBeLessThanOrEqual(10 + 1e-6);
    expect(sim.tanks[tank]).toBeGreaterThanOrEqual(0);
  });

  it('removing a tank gives its gas to the room it stood in', () => {
    const s = patch(20, 3);
    power(s);
    expect(s.placeMachine(K(6, 0, 0), 'o2tank')).toBe(true);
    const sim = createSim(s);
    sim.crew.length = 0;
    const tank = K(6, 0, 0);
    const before = total(sim, 'o2');
    expect(s.removeMachineAt(tank)).toBe(true);
    syncSim(s, sim);
    expect(sim.tanks[tank]).toBeUndefined();
    expect(total(sim, 'o2')).toBeCloseTo(before, 6);
  });
});

describe('doors, breaches and walking to better air', () => {
  it('a door closes under a large pressure difference, and an open door lets gas through', () => {
    const s = patch(20, 2);
    wallColumn(s, 10, 0);
    const sim = createSim(s);
    sim.crew.length = 0;
    setLevel(s, sim, K(5, 0, 0), 'o2', 30);
    setLevel(s, sim, K(15, 0, 0), 'o2', 10);
    const rep = stepSim(s, sim, DT);
    expect(rep.closedDoors).toBeGreaterThan(0);
    expect(levelAtCell(s, sim, K(15, 0, 0), 'o2')).toBeCloseTo(10, 6);

    setLevel(s, sim, K(5, 0, 0), 'o2', 22);
    setLevel(s, sim, K(15, 0, 0), 'o2', 20);
    const open = stepSim(s, sim, DT);
    expect(open.closedDoors).toBe(0);
    expect(levelAtCell(s, sim, K(15, 0, 0), 'o2')).toBeGreaterThan(20);
  });

  it('a breach drains the room it is in', () => {
    const s = patch(20, 2);
    const sim = createSim(s);
    sim.crew.length = 0;
    const edge = breachRandom(s, sim, () => 0);
    expect(edge).not.toBeNull();
    const inside = s.roomAt(K(0, 0, 0))!;
    const before = sim.o2[inside.anchor];
    run(s, sim, 50);
    expect(sim.o2[inside.anchor]).toBeLessThan(before * 0.5);
  });

  it('a crew member in a room with too much CO2 walks to a room with good air', () => {
    const s = patch(20, 2);
    wallColumn(s, 10, 0);
    const sim = createSim(s);
    sim.crew.length = 0;
    sim.water = 0;
    setLevel(s, sim, K(5, 0, 0), 'co2', 4);
    setLevel(s, sim, K(15, 0, 0), 'co2', CO2_STANDARD);
    sim.crew.push(newMember(2, 'W', K(5, 0, 0), null));
    run(s, sim, 150);
    const c = sim.crew[0];
    expect(s.roomAt(c.cell)?.anchor).toBe(s.roomAt(K(15, 0, 0))?.anchor);
  });

  it('emptyAir gives every room standard levels', () => {
    const s = patch(4, 1);
    const st = emptyAir(s);
    expect(levelOf(st, 'o2', s.roomAt(K(0, 0, 0))!.anchor, 16)).toBeCloseTo(O2_STANDARD, 6);
    expect(levelOf(st, 'co2', s.roomAt(K(0, 0, 0))!.anchor, 16)).toBeCloseTo(CO2_STANDARD, 6);
  });
});

describe('System Terminal: a working terminal seals breached rooms against injection', () => {
  /** A strip with an O2 tank, a pump and an O2 vent, a hull breach, and optionally a terminal. */
  function breachedStrip(withTerminal: boolean): { s: Ship; sim: SimState } {
    const s = patch(20, 3);
    power(s);
    expect(s.placeMachine(K(3, 0, 0), 'luftpumpe')).toBe(true);
    expect(s.placeMachine(K(6, 0, 0), 'o2tank')).toBe(true);
    expect(s.placeMachine(K(12, 0, 0), 'o2auslass')).toBe(true);
    if (withTerminal) expect(s.placeMachine(K(4, 0, 0), 'terminal')).toBe(true);
    const sim = createSim(s);
    sim.crew.length = 0;
    sim.water = 0;
    syncSim(s, sim);
    setLevel(s, sim, K(12, 0, 0), 'o2', 10); // the room is short of O2
    sim.breaches = [s.breachCandidates()[0]];
    return { s, sim };
  }

  it('a working terminal keeps the tanks full while the room is breached, and says so', () => {
    const { s, sim } = breachedStrip(true);
    const before = sim.tanks[K(6, 0, 0)];
    const rep = run(s, sim, 20);
    expect(sim.tanks[K(6, 0, 0)]).toBe(before);
    expect(rep.issues.get(K(12, 0, 0))?.text).toContain('sealed by System Terminal');
  });

  it('without a terminal the breach drains the tanks: injection goes into the room', () => {
    const { s, sim } = breachedStrip(false);
    const before = sim.tanks[K(6, 0, 0)];
    run(s, sim, 20);
    expect(sim.tanks[K(6, 0, 0)]).toBeLessThan(before);
  });

  it('a terminal that is off stops the isolation, and is reported', () => {
    const { s, sim } = breachedStrip(true);
    expect(s.setState(K(4, 0, 0), 'aus')).toBe(true);
    const before = sim.tanks[K(6, 0, 0)];
    const rep = run(s, sim, 20);
    expect(sim.tanks[K(6, 0, 0)]).toBeLessThan(before);
    expect(rep.issues.get(K(4, 0, 0))?.text).toContain('breach isolation disabled');
    expect(rep.warnings.join(' ')).toContain('System Terminal offline');
  });
});

describe('suffocation and oxygen poisoning', () => {
  function crewStrip(): { s: Ship; sim: SimState } {
    const s = patch(20, 3);
    power(s);
    const sim = createSim(s);
    sim.crew.length = 0;
    sim.water = 0;
    syncSim(s, sim);
    sim.crew.push(newMember(1, 'S', K(5, 0, 0), null));
    return { s, sim };
  }

  it('high CO2 alone starts suffocation; standard air does not', () => {
    const { s, sim } = crewStrip();
    setLevel(s, sim, K(5, 0, 0), 'co2', 5);
    run(s, sim, 1);
    expect(condition(sim.crew[0], 'suffocation')).toBeGreaterThan(0);

    const calm = crewStrip();
    run(calm.s, calm.sim, 1);
    expect(condition(calm.sim.crew[0], 'suffocation')).toBe(0);
  });

  it('sustained high O2 builds oxygen poisoning slowly; standard air does not', () => {
    const { s, sim } = crewStrip();
    setLevel(s, sim, K(5, 0, 0), 'o2', 30);
    run(s, sim, Math.round(DAY_SECONDS / DT));
    const poison = condition(sim.crew[0], 'poisoning');
    expect(poison).toBeGreaterThan(0);
    expect(poison).toBeLessThan(1);

    const calm = crewStrip();
    run(calm.s, calm.sim, Math.round(DAY_SECONDS / DT));
    expect(condition(calm.sim.crew[0], 'poisoning')).toBe(0);
  });

  it('saves from before the overhaul: hypoxia loads as suffocation', () => {
    expect(migrateConditions([{ id: 'hypoxia', severity: 0.4 }])).toEqual([{ id: 'suffocation', severity: 0.4 }]);
    expect(migrateConditions(undefined)).toEqual([]);
  });
});
