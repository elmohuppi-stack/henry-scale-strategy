import { describe, expect, it } from 'vitest';
import { cellKey, EDGE_INDICES, edgeKey, neighbor, parseCell } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { createSim, DT, syncSim, type SimState } from '../src/sim/world';
import { airlockRooms, airlockStep, requestAirlock, spacePump } from '../src/sim/airlock';
import { seeded } from '../src/sim/rng';

/** The four triangles of square (i, 0). */
const square = (i: number): string[] => [0, 1, 2, 3].map((d) => cellKey(i, 0, d));

/** The edge between two neighboring triangles of set a and set b. */
function sharedEdge(a: string[], b: string[]): string {
  for (const k of a) {
    const [i, j, d] = parseCell(k);
    for (const e of EDGE_INDICES) {
      if (b.includes(cellKey(...neighbor(i, j, d, e)))) return edgeKey(i, j, d, e);
    }
  }
  throw new Error('squares do not touch');
}

/** An outer edge of a square (no floor on the other side). */
function outerEdge(s: Ship, a: string[]): string {
  for (const k of a) {
    const [i, j, d] = parseCell(k);
    for (const e of EDGE_INDICES) {
      if (!s.floor.has(cellKey(...neighbor(i, j, d, e)))) return edgeKey(i, j, d, e);
    }
  }
  throw new Error('no outer edge');
}

/** Corridor (S0), airlock with two airlock doors and a pressure pump (S1), vacuum room (S2). */
function build(withSpace = false) {
  const s = new Ship();
  const S0 = square(0), S1 = square(1), S2 = square(2);
  for (const k of [...S0, ...S1, ...S2]) s.setFloor(k, true);
  const e01 = sharedEdge(S0, S1);
  const e12 = sharedEdge(S1, S2);
  s.setAirlockDoor(e01, true);
  // A room with three airlock doors is not an airlock: with a door to space the far side is a wall
  if (withSpace) s.setWall(e12, true);
  else s.setAirlockDoor(e12, true);
  s.placeMachine(S1[1], 'schleuse', 0);
  const pump = [...s.machines].find(([, t]) => t === 'schleuse')![0];
  const eOut = withSpace ? outerEdge(s, S1) : null;
  if (eOut) s.setAirlockDoor(eOut, true);
  return { s, S0, S1, S2, e01, e12, pump, eOut };
}

/** A simulation with no crew, the tanks empty and the rooms at the given O2 pressure (kPa), no CO2. */
function simAt(s: Ship, kpaByRoom: (cell: string) => number): SimState {
  const sim = createSim(s);
  sim.crew.length = 0;
  sim.corpses.length = 0;
  syncSim(s, sim);
  for (const room of s.rooms()) {
    const kpa = kpaByRoom(room.cells[0]);
    sim.o2[room.anchor] = kpa * room.cells.length;
    sim.co2[room.anchor] = 0;
  }
  sim.tanks = { t_o2: 0, t_co2: 0 };
  sim.tankGas = { t_o2: 'o2', t_co2: 'co2' };
  return sim;
}

const pressureOf = (s: Ship, sim: SimState, cell: string): number => {
  const room = s.roomAt(cell)!;
  return ((sim.o2[room.anchor] ?? 0) + (sim.co2[room.anchor] ?? 0)) / room.cells.length;
};

describe('airlock rooms (SM6 phase 7)', () => {
  it('a room with two airlock doors and a pressure pump is an airlock', () => {
    const { s, S1, e01, e12 } = build();
    const rooms = airlockRooms(s);
    expect(rooms.length).toBe(1);
    expect(rooms[0].room.cells).toContain(S1[0]);
    expect([...rooms[0].doors].sort()).toEqual([e01, e12].sort());
  });

  it('without a door to space there is no jettison airlock', () => {
    const { s } = build();
    expect(spacePump(s)).toBeNull();
  });

  it('with a door to space the pump is the jettison pump', () => {
    const { s, pump } = build(true);
    expect(spacePump(s)).toBe(pump);
  });
});

describe('airlock cycle (SM6 phase 7)', () => {
  it('a cycle to vacuum pumps the air into the tanks, opens the door, and closes', () => {
    const { s, S1, e12, pump } = build();
    const sim = simAt(s, (k) => (S1.includes(k) ? 21 : 0));
    const room = s.roomAt(S1[0])!;
    const before = sim.o2[room.anchor];
    sim.powered = new Set([pump]);
    requestAirlock(s, sim, e12);
    let opened = false;
    for (let n = 0; n < 600; n++) {
      airlockStep(s, sim, DT);
      if (sim.airlockOpen.has(e12)) opened = true;
      if (opened && sim.airlocks[room.anchor].phase === 'idle') break;
    }
    expect(opened).toBe(true);
    expect(sim.airlockOpen.size).toBe(0);
    expect(pressureOf(s, sim, S1[0])).toBeLessThan(0.6);
    // The gas is kept in the tanks, not lost
    expect(sim.tanks.t_o2).toBeGreaterThan(0);
    expect(sim.o2[room.anchor] + sim.tanks.t_o2).toBeCloseTo(before, 0);
  });

  it('a cycle back pumps air in from the tanks before the inner door opens', () => {
    const { s, S0, S1, e01, pump } = build();
    const sim = simAt(s, (k) => (S0.includes(k) ? 21 : 0));
    sim.tanks.t_o2 = 500;
    sim.powered = new Set([pump]);
    requestAirlock(s, sim, e01);
    let opened = false;
    for (let n = 0; n < 600; n++) {
      airlockStep(s, sim, DT);
      if (sim.airlockOpen.has(e01)) { opened = true; break; }
    }
    expect(opened).toBe(true);
    expect(pressureOf(s, sim, S1[0])).toBeGreaterThan(19);
    expect(sim.tanks.t_o2).toBeLessThan(500);
  });

  it('two airlock doors are never open in the same step', () => {
    const { s, S0, S1, S2, e01, e12, pump } = build();
    const sim = simAt(s, (k) => (S0.includes(k) ? 21 : S1.includes(k) ? 10 : 0));
    sim.powered = new Set([pump]);
    sim.tanks.t_o2 = 1000;
    sim.tanks.t_co2 = 1000;
    const rnd = seeded(3);
    for (let n = 0; n < 2000; n++) {
      if (rnd() < 0.03) requestAirlock(s, sim, rnd() < 0.5 ? e01 : e12);
      airlockStep(s, sim, DT);
      expect(sim.airlockOpen.has(e01) && sim.airlockOpen.has(e12)).toBe(false);
      if (rnd() < 0.01) sim.o2[s.roomAt(S2[0])!.anchor] = rnd() * 20 * s.roomAt(S2[0])!.cells.length;
    }
  });

  it('without power nothing opens and the requests wait', () => {
    const { s, S1, e12 } = build();
    const sim = simAt(s, (k) => (S1.includes(k) ? 21 : 0));
    sim.powered = new Set();
    requestAirlock(s, sim, e12);
    for (let n = 0; n < 100; n++) airlockStep(s, sim, DT);
    const st = sim.airlocks[s.roomAt(S1[0])!.anchor];
    expect(st.phase).toBe('idle');
    expect(st.requests).toEqual(['B']);
    expect(sim.airlockOpen.size).toBe(0);
  });

  it('a corpse in an airlock goes out through the hull door, which is plated again afterwards', () => {
    const { s, S1, eOut, pump } = build(true);
    if (!eOut) throw new Error('no outer door');
    const sim = simAt(s, (k) => (S1.includes(k) ? 21 : 0));
    sim.powered = new Set([pump]);
    sim.corpses.push({ id: 1, name: 'Test', cell: S1[0], age: 0 });
    let opened = false;
    for (let n = 0; n < 600; n++) {
      airlockStep(s, sim, DT);
      if (sim.airlockOpen.has(eOut)) { opened = true; expect(s.hull.has(eOut)).toBe(false); }
      if (opened && sim.airlocks[s.roomAt(S1[0])!.anchor].phase === 'idle') break;
    }
    expect(opened).toBe(true);
    expect(sim.corpses.length).toBe(0);
    expect(sim.stats.jettisoned).toBe(1);
    expect(s.hull.has(eOut)).toBe(true);
  });
});
