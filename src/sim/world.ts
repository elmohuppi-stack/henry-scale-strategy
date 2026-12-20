// Simulation: power grid, oxygen, water and food cycle, air pressure.
// No rendering. Time in seconds. One game day is DAY_SECONDS seconds.
// All numbers here are placeholders for trying things out, not values from a source.
//
// Rules:
//  - Power and oxygen only flow through cables / pipes and the machines themselves.
//    Walls do not stop them: a cable may pass through a wall. Removing a cable
//    breaks the circuit.
//  - The reactor only delivers power if a cooling loop stands in the same room.
//  - When power is short, machines are switched off by priority (priority 4 first, 1 last).
//    Batteries fill the gap until they are empty.
//  - Air equalizes between neighboring triangles. Doors close when the pressure difference is large.
//  - Breaches in the hull let air escape from the adjacent triangle.

import { cellKey, EDGE_INDICES, edgeCells, edgeKey, neighbor, parseCell } from './grid';
import { MACHINES, machineLoad, type MachineState } from './machines';
import type { MachineInst, Ship } from './ship';

export const DAY_SECONDS = 60;
export const DT = 0.1;
/** Crew (fixed, until M5) */
export const CREW = 9;
export const REACTOR_MW = 120;
/** Storage capacity of one battery in MWs (megawatt-seconds) */
export const BATTERY_MWS = 200;
/** Placeholder: oxygen consumption per person and day, in percent per triangle */
export const AIR_PER_PERSON_DAY = 0.5;
/** Placeholder: oxygen production per running algae tank and day, in percent per pipe triangle */
export const ALGAE_O2_PER_DAY = 3;
export const ALGAE_WATER_PER_DAY = 0.5;
export const HYDRO_FOOD_PER_DAY = 3;
export const HYDRO_WATER_PER_DAY = 1;
export const SMELT_L_PER_DAY = 40;
export const WATER_PER_PERSON_DAY = 3;
export const FOOD_PER_PERSON_DAY = 1;
/** Share of water returned by recycling */
export const RECYCLE_RATE = 0.85;
/** Air loss at a breach in percent per second */
export const BREACH_LOSS = 20;
/** A door closes when the pressure difference is larger than this (in percentage points) */
export const DOOR_CLOSE_DIFF = 30;
/** Air equalization between neighboring triangles per second */
const DIFF_K = 0.5;
const START_WATER = 600;
const START_ICE = 1200;
const START_FOOD = CREW * 60;

export interface SimState {
  /** Game time in seconds */
  time: number;
  water: number;
  ice: number;
  food: number;
  /** Air pressure in percent per floor triangle */
  air: Record<string, number>;
  /** Battery charge in MWs per anchor key */
  charge: Record<string, number>;
  /** Breaches: hull edges through which air escapes */
  breaches: string[];
  /** Smoothed net water consumption in liters per day (negative = loss) */
  waterRate: number;
  /** Ship revision the air, battery and breach data was last synced with */
  rev?: number;
}

export interface Report {
  day: number;
  /** Powered machines that should be running */
  powered: Set<string>;
  /** Machines that should be running but have no power */
  unpowered: Set<string>;
  supplyMW: number;
  demandMW: number;
  closedDoors: number;
  avgAir: number;
  water: number;
  ice: number;
  food: number;
  foodDays: number;
  waterDays: number;
  warnings: string[];
}

export function createSim(ship: Ship): SimState {
  const sim: SimState = { time: 0, water: START_WATER, ice: START_ICE, food: START_FOOD, air: {}, charge: {}, breaches: [], waterRate: 0 };
  syncSim(ship, sim);
  return sim;
}

/** Syncs air, batteries and breaches with the ship (after changes to the build). */
export function syncSim(ship: Ship, sim: SimState): void {
  if (sim.rev === ship.revision) return;
  for (const k of ship.floor) if (sim.air[k] === undefined) sim.air[k] = 100;
  for (const k of Object.keys(sim.air)) if (!ship.floor.has(k)) delete sim.air[k];
  const bats = new Set([...ship.machines].filter(([, t]) => t === 'batterie').map(([a]) => a));
  for (const a of bats) if (sim.charge[a] === undefined) sim.charge[a] = 0;
  for (const a of Object.keys(sim.charge)) if (!bats.has(a)) delete sim.charge[a];
  if (sim.breaches.length) {
    const hull = new Set(ship.hullEdges());
    sim.breaches = sim.breaches.filter((e) => hull.has(e));
  }
  sim.rev = ship.revision;
}

/** Creates a breach on a random hull edge. Returns the edge or null. */
export function breachRandom(ship: Ship, sim: SimState, rng: () => number = Math.random): string | null {
  const hull = ship.hullEdges().filter((e) => !sim.breaches.includes(e));
  if (!hull.length) return null;
  const e = hull[Math.floor(rng() * hull.length)];
  sim.breaches.push(e);
  return e;
}

export function sealBreaches(sim: SimState): void {
  sim.breaches = [];
}

/** Connected groups of triangles from `cond`. Triangles connect across edges, regardless of walls. */
function groups(cond: Set<string>): Map<string, number> {
  const comp = new Map<string, number>();
  let id = 0;
  for (const start of cond) {
    if (comp.has(start)) continue;
    comp.set(start, id);
    const stack = [start];
    while (stack.length) {
      const k = stack.pop()!;
      const [i, j, d] = parseCell(k);
      for (const e of EDGE_INDICES) {
        const n = cellKey(...neighbor(i, j, d, e));
        if (!cond.has(n) || comp.has(n)) continue;
        comp.set(n, id);
        stack.push(n);
      }
    }
    id++;
  }
  return comp;
}

/**
 * Everything in the ship that does not change during a simulation run: the cable and pipe networks
 * and the floor neighbors for air exchange. Rebuilt only when the ship changes.
 */
interface Topology {
  rev: number;
  machines: MachineInst[];
  /** Power network id per machine anchor (cable or machine footprint) */
  powerNet: Map<string, number>;
  /** Machines per power network */
  powerMachines: Map<number, MachineInst[]>;
  /** Oxygen network id per cell (pipe or algae tank footprint) */
  oxyNet: Map<string, number>;
  /** Pipe cells per oxygen network */
  pipesOf: Map<number, string[]>;
  /** Floor neighbors for air exchange: [a, b, edge, isDoor] with a < b, walls excluded */
  pairs: [string, string, string, boolean][];
}

const topoCache = new WeakMap<Ship, Topology>();

function topology(ship: Ship): Topology {
  const cached = topoCache.get(ship);
  if (cached && cached.rev === ship.revision) return cached;

  const machines = ship.machineList();
  const condE = new Set<string>(ship.cables);
  for (const m of machines) for (const k of m.cells) condE.add(k);
  const compE = groups(condE);
  const powerNet = new Map<string, number>();
  const powerMachines = new Map<number, MachineInst[]>();
  for (const m of machines) {
    const id = compE.get(m.anchor);
    if (id === undefined) continue;
    powerNet.set(m.anchor, id);
    (powerMachines.get(id) ?? powerMachines.set(id, []).get(id)!).push(m);
  }

  const condO = new Set<string>(ship.pipes);
  for (const m of machines) if (m.type === 'algentank') for (const k of m.cells) condO.add(k);
  const compO = groups(condO);
  const oxyNet = new Map<string, number>();
  const pipesOf = new Map<number, string[]>();
  for (const [k, id] of compO) oxyNet.set(k, id);
  for (const k of ship.pipes) {
    const id = compO.get(k);
    if (id !== undefined) (pipesOf.get(id) ?? pipesOf.set(id, []).get(id)!).push(k);
  }

  const pairs: [string, string, string, boolean][] = [];
  for (const k of ship.floor) {
    const [i, j, d] = parseCell(k);
    for (const e of EDGE_INDICES) {
      const nk = cellKey(...neighbor(i, j, d, e));
      if (!ship.floor.has(nk) || nk < k) continue;
      const ek = edgeKey(i, j, d, e);
      if (ship.walls.has(ek)) continue;
      pairs.push([k, nk, ek, ship.doors.has(ek)]);
    }
  }

  const topo: Topology = { rev: ship.revision, machines, powerNet, powerMachines, oxyNet, pipesOf, pairs };
  topoCache.set(ship, topo);
  return topo;
}

/** A cooling loop in the same room that is not off. */
function hasCooler(ship: Ship, m: MachineInst): boolean {
  const room = ship.roomAt(m.anchor);
  return !!room && room.machines.some((a) => {
    const x = ship.machineAt(a);
    return x?.type === 'kuehler' && x.state !== 'aus';
  });
}

/** One simulation step of length dt (seconds). */
export function stepSim(ship: Ship, sim: SimState, dt = DT): Report {
  syncSim(ship, sim);
  const topo = topology(ship);
  const warnings: string[] = [];
  const insts = topo.machines;

  // ---------- Power ----------
  const powered = new Set<string>();
  const unpowered = new Set<string>();
  let supplyTotal = 0;
  let demandTotal = 0;
  for (const members of topo.powerMachines.values()) {
    let supply = 0;
    const consumers: MachineInst[] = [];
    const bats: MachineInst[] = [];
    for (const m of members) {
      if (m.type === 'reaktor') {
        if (m.state === 'aus') continue;
        if (hasCooler(ship, m)) supply += REACTOR_MW;
        else warnings.push('Reactor without a cooling loop in its room supplies no power.');
      } else if (m.type === 'batterie') {
        bats.push(m);
      } else if (machineLoad(m.type, m.state) > 0) {
        consumers.push(m);
      }
    }
    const stored = bats.reduce((s, b) => s + (sim.charge[b.anchor] ?? 0), 0);
    let demand = consumers.reduce((s, m) => s + machineLoad(m.type, m.state), 0);
    const available = supply + stored / dt;
    // Shut down: high priority number first, then by anchor for stability
    const order = [...consumers].sort((a, b) => MACHINES[b.type].prio - MACHINES[a.type].prio || (a.anchor < b.anchor ? -1 : 1));
    const shed = new Set<string>();
    for (const m of order) {
      if (demand <= available) break;
      demand -= machineLoad(m.type, m.state);
      shed.add(m.anchor);
    }
    for (const m of consumers) (shed.has(m.anchor) ? unpowered : powered).add(m.anchor);
    supplyTotal += supply;
    demandTotal += demand;

    // Power flow: generation first, the rest from batteries; surplus charges batteries
    const net = demand - supply;
    if (net > 0) {
      let need = net * dt;
      for (const b of bats) {
        const take = Math.min(sim.charge[b.anchor] ?? 0, need);
        sim.charge[b.anchor] = (sim.charge[b.anchor] ?? 0) - take;
        need -= take;
      }
    } else {
      let surplus = -net * dt;
      for (const b of bats) {
        const add = Math.min(BATTERY_MWS - (sim.charge[b.anchor] ?? 0), surplus);
        sim.charge[b.anchor] = (sim.charge[b.anchor] ?? 0) + add;
        surplus -= add;
      }
    }
  }

  // ---------- Water, food, ice ----------
  const crewWater = (CREW * WATER_PER_PERSON_DAY * dt) / DAY_SECONDS;
  const crewFood = (CREW * FOOD_PER_PERSON_DAY * dt) / DAY_SECONDS;
  const waterBefore = sim.water;
  sim.water -= crewWater;
  sim.food -= crewFood;
  if (insts.some((m) => m.type === 'aufbereiter' && m.state === 'aktiv' && powered.has(m.anchor))) {
    sim.water += crewWater * RECYCLE_RATE;
  }
  for (const m of insts) {
    if (!powered.has(m.anchor) || m.state !== 'aktiv') continue;
    if (m.type === 'hydro') {
      sim.food += (HYDRO_FOOD_PER_DAY * dt) / DAY_SECONDS;
      sim.water -= (HYDRO_WATER_PER_DAY * dt) / DAY_SECONDS;
    } else if (m.type === 'algentank') {
      sim.water -= (ALGAE_WATER_PER_DAY * dt) / DAY_SECONDS;
    } else if (m.type === 'schmelzer') {
      const amt = Math.min(sim.ice, (SMELT_L_PER_DAY * dt) / DAY_SECONDS);
      sim.ice -= amt;
      sim.water += amt;
    }
  }
  sim.water = Math.max(0, sim.water);
  sim.food = Math.max(0, sim.food);
  sim.ice = Math.max(0, sim.ice);
  const instantRate = ((sim.water - waterBefore) / dt) * DAY_SECONDS;
  sim.waterRate = sim.waterRate * 0.95 + instantRate * 0.05;

  // ---------- Oxygen: production, consumption, breaches, equalization, doors ----------
  const producing = new Map<number, number>();
  for (const m of insts) {
    if (m.type !== 'algentank' || m.state !== 'aktiv' || !powered.has(m.anchor)) continue;
    const id = topo.oxyNet.get(m.anchor);
    if (id !== undefined) producing.set(id, (producing.get(id) ?? 0) + 1);
  }

  const air = sim.air;
  const keys = Object.keys(air);
  const consumePerCell = (CREW * AIR_PER_PERSON_DAY * dt) / DAY_SECONDS;
  for (const k of keys) air[k] = Math.max(0, air[k] - consumePerCell);
  for (const [id, n] of producing) {
    const add = (n * ALGAE_O2_PER_DAY * dt) / DAY_SECONDS;
    for (const k of topo.pipesOf.get(id) ?? []) air[k] = Math.min(100, air[k] + add);
  }
  for (const e of sim.breaches) {
    const [a, b] = edgeCells(e);
    const inside = ship.floor.has(cellKey(...a)) ? a : b;
    const k = cellKey(...inside);
    if (air[k] !== undefined) air[k] = Math.max(0, air[k] - BREACH_LOSS * dt);
  }
  const delta = new Map<string, number>();
  let closedDoors = 0;
  for (const [a, b, , isDoor] of topo.pairs) {
    const diff = air[b] - air[a];
    if (isDoor && Math.abs(diff) > DOOR_CLOSE_DIFF) { closedDoors++; continue; }
    const f = diff * DIFF_K * dt;
    delta.set(a, (delta.get(a) ?? 0) + f);
    delta.set(b, (delta.get(b) ?? 0) - f);
  }
  for (const [k, dl] of delta) air[k] = Math.min(100, Math.max(0, air[k] + dl));
  const avgAir = keys.length ? keys.reduce((s, k) => s + air[k], 0) / keys.length : 0;

  // ---------- Time and reports ----------
  sim.time += dt;
  const waterDays = sim.waterRate < -0.01 ? sim.water / -sim.waterRate : Infinity;
  const foodDays = sim.food / (CREW * FOOD_PER_PERSON_DAY);

  if (sim.breaches.length) warnings.push(`${sim.breaches.length} breach(es) in the hull.`);
  if (closedDoors) warnings.push(`${closedDoors} bulkhead(s) closed (pressure difference).`);
  for (const a of unpowered) {
    const t = ship.machines.get(a);
    if (t) warnings.push(`${MACHINES[t].name} has no power.`);
  }
  if (avgAir < 40) warnings.push('Air below 40 %.');
  if (waterDays < 10) warnings.push('Water lasts less than 10 days.');

  return {
    day: Math.floor(sim.time / DAY_SECONDS) + 1,
    powered,
    unpowered,
    supplyMW: supplyTotal,
    demandMW: demandTotal,
    closedDoors,
    avgAir,
    water: sim.water,
    ice: sim.ice,
    food: sim.food,
    foodDays,
    waterDays,
    warnings: [...new Set(warnings)],
  };
}

export function stateLabel(s: MachineState): string {
  return s === 'aus' ? 'Off' : s === 'bereit' ? 'Standby' : 'Active';
}
