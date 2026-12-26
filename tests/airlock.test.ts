import { describe, expect, it } from 'vitest';
import { cellKey, EDGE_INDICES, edgeKey, neighbor, parseCell } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { createSim, DT, syncSim, type SimState } from '../src/sim/world';
import { airlockRooms, airlockStep, requestAirlock, spacePump } from '../src/sim/airlock';
import { seeded } from '../src/sim/rng';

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

/** The four triangles of square (i, j). */
const sq = (i: number, j = 0): string[] => [0, 1, 2, 3].map((d) => cellKey(i, j, d));

/**
 * Corridor (square 0), airlock door (1), airlock room with a pressure pump (2), airlock door (3), vacuum room (4),
 * all in one row. Walls go round the row. With a door to space, square 3 is a wall and the airlock room gets an
 * outer door on its top side (2,1), which is a door group with space beyond it.
 */
function build(withSpace = false) {
  const s = new Ship();
  const S0 = sq(0), D01 = sq(1), S1 = sq(2), D12 = sq(3), S2 = sq(4);
  // Walls round the row: the rows above and below it, and the two ends
  for (let i = -1; i <= 5; i++) for (const j of [-1, 1]) for (const k of sq(i, j)) s.setWallTile(k, true);
  for (const i of [-1, 5]) for (const k of sq(i, 0)) s.setWallTile(k, true);
  for (const k of [...S0, ...S1, ...S2]) s.setFloor(k, true);
  if (withSpace) for (const k of D12) s.setWallTile(k, true);
  else for (const k of D12) s.setFloor(k, true);
  for (const k of D01) s.setFloor(k, true);
  if (!s.setDoorGroup(['1,0'], true)) throw new Error('airlock test: door 1,0');
  let e12: string | null = null;
  if (!withSpace) {
    if (!s.setDoorGroup(['3,0'], true)) throw new Error('airlock test: door 3,0');
    e12 = sharedEdge(S1, D12);
  }
  const e01 = sharedEdge(S1, D01);
  s.placeMachine(S1[1], 'schleuse', 0);
  const pump = [...s.machines].find(([, t]) => t === 'schleuse')![0];
  let eOut: string | null = null;
  if (withSpace) {
    for (const k of sq(2, 1)) s.setFloor(k, true);
    if (!s.setDoorGroup(['2,1'], true)) throw new Error('airlock test: outer door 2,1');
    eOut = sharedEdge(S1, sq(2, 1));
  }
  return { s, S0, S1, S2, e01, e12: e12 as string, pump, eOut };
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

  it('a corpse in an airlock goes out through the hull door, which is shut again afterwards', () => {
    const { s, S1, eOut, pump } = build(true);
    if (!eOut) throw new Error('no outer door');
    const sim = simAt(s, (k) => (S1.includes(k) ? 21 : 0));
    sim.powered = new Set([pump]);
    sim.corpses.push({ id: 1, name: 'Test', cell: S1[0], age: 0 });
    let opened = false;
    for (let n = 0; n < 600; n++) {
      airlockStep(s, sim, DT);
      if (sim.airlockOpen.has(eOut)) opened = true;
      if (opened && sim.airlocks[s.roomAt(S1[0])!.anchor].phase === 'idle') break;
    }
    expect(opened).toBe(true);
    expect(sim.corpses.length).toBe(0);
    expect(sim.stats.jettisoned).toBe(1);
    expect(sim.airlockOpen.has(eOut)).toBe(false);
  });
});
