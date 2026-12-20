// Simulation: power, oxygen, water, wastewater, biomass, food, air, breaches and ice chunks.
// No rendering. Time in seconds. One game day is DAY_SECONDS seconds.
// All numbers here are placeholders for trying things out, not values from a source.
//
// Rules:
//  - Power flows through cables and the machines themselves. Walls do not stop it.
//    A cut cable (ship.brokenCables) does not conduct. A ring of cables keeps the power on.
//  - The reactor only delivers power if a cooling loop stands in the same room.
//  - When power is short, machines are switched off by priority (priority 4 first, 1 last).
//    Batteries fill the gap until they are empty.
//  - Oxygen from running algae tanks flows through pipes (only where pipes are laid) to the running
//    oxygen outlets on the same network. Each outlet releases its share into the room it stands in.
//  - Air equalizes between neighboring triangles. Doors close when the pressure difference is large.
//  - Breaches in the hull let air escape from the adjacent triangle. Each breach can be repaired.
//  - Ice chunks drift within reach of the hull. Grabbing one puts its ice into the hangar.
//  - Every machine that does not work as expected gets an Issue with the reason (see Report.issues).

import { cellKey, centroid, distToSegment, EDGE_INDICES, edgeCells, edgeKey, edgeWorld, neighbor, parseCell, type Pt } from './grid';
import { MACHINES, machineLoad, type MachineState } from './machines';
import type { MachineInst, Ship } from './ship';
import { CREW_SIZE, type Corpse, type CrewMember, decayName, isAlive, spawnCrew, stepCrew } from './crew';
import { addCorpseJobs, addRepairJobs, type Job } from './jobs';
import { stepContamination } from './contam';
import { DAY_SECONDS, FOOD_PER_PERSON_DAY } from './constants';

export { AIR_PER_PERSON_DAY, DAY_SECONDS, FOOD_PER_PERSON_DAY, WATER_PER_PERSON_DAY } from './constants';
export const DT = 0.1;
export const REACTOR_MW = 120;
/** Storage capacity of one battery in MWs (megawatt-seconds) */
export const BATTERY_MWS = 200;
/** Average air value added per running algae tank and day (released by the outlets it is piped to) */
export const ALGAE_O2_PER_DAY = 1.2;
export const ALGAE_BIOMASS_PER_DAY = 4;
export const ALGAE_WATER_PER_DAY = 0.5;
export const HYDRO_FOOD_PER_DAY = 3;
/** Biomass a hydroponic bed needs per day to produce HYDRO_FOOD_PER_DAY */
export const HYDRO_BIOMASS_PER_DAY = 3;
export const HYDRO_WATER_PER_DAY = 1;
export const SMELT_L_PER_DAY = 40;
/** Wastewater one running recycler processes per day (liters) */
export const RECYCLE_CAP_PER_DAY = 40;
/** Share of processed wastewater that returns as water; the rest is lost */
export const RECYCLE_RATE = 0.85;
/** Air loss at a breach in percent per second */
export const BREACH_LOSS = 20;
/** A door closes when the pressure difference is larger than this (in percentage points) */
export const DOOR_CLOSE_DIFF = 30;
/** Air equalization between neighboring triangles per second */
const DIFF_K = 0.5;
export const START_WATER = 150;
export const START_FOOD = CREW_SIZE * 60;
/** Ice per chunk in liters */
export const CHUNK_LITERS = 80;
/** Chunks drift and stay within this distance (squares) of the hull's bounding box */
export const CHUNK_REACH = 5;
/** Days between two chunks: a random value in [min, max] */
export const CHUNK_INTERVAL_DAYS: [number, number] = [5, 8];
/** Days a chunk stays in reach before it drifts away */
export const CHUNK_LIFE_DAYS = 2.5;
/** First chunk after this many seconds */
const FIRST_CHUNK_S = 20;
const CHUNK_SPEED = 0.02;

export interface IceChunk {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  liters: number;
  /** Seconds until it drifts away */
  ttl: number;
}

export interface SimState {
  /** Game time in seconds */
  time: number;
  /** Drinking water in liters */
  water: number;
  /** Wastewater waiting for recycling in liters */
  wastewater: number;
  /** Algae biomass (nutrients for the hydroponic beds) */
  biomass: number;
  /** Ice in the hangar in liters (sources: grabbed chunks) */
  ice: number;
  food: number;
  /** Air pressure in percent per floor triangle */
  air: Record<string, number>;
  /** Battery charge in MWs per anchor key */
  charge: Record<string, number>;
  /** Breaches: hull edges through which air escapes */
  breaches: string[];
  /** Smoothed net water change in liters per day (negative = loss) */
  waterRate: number;
  /** The crew (living and dead) and the corpses; shared with ship.crewState */
  crew: CrewMember[];
  corpses: Corpse[];
  /** Jobs of the crew (build, repair, relocate, bury, jettison) */
  jobs: Job[];
  /** Contamination in percent per floor triangle */
  contamination: Record<string, number>;
  /** Counts of corpses buried and jettisoned */
  stats: { buried: number; jettisoned: number };
  /** Machines with power in the last step (set by stepSim) */
  powered: Set<string>;
  /** Notes from the crew about failed jobs; cleared every step */
  notes: string[];
  /** Ice chunks drifting around the ship */
  chunks: IceChunk[];
  /** Chunk ids hauled in this step (see jobs.ts JobWorld) */
  hauled?: number[];
  nextChunkAt: number;
  nextChunkId: number;
  /** Random numbers for spawns (injectable for tests) */
  rng: () => number;
  /** Ship revision the air, battery and breach data was last synced with */
  rev?: number;
}

export type IssueLevel = 'warn' | 'fail';
export interface Issue {
  level: IssueLevel;
  /** Machine name and reason, e.g. "Algae tank: no oxygen outlet is connected by pipes." */
  text: string;
}

export interface Report {
  day: number;
  /** Powered machines that should be running */
  powered: Set<string>;
  /** Machines that should be running but have no power */
  unpowered: Set<string>;
  /** Reason per machine anchor for everything that does not work as expected */
  issues: Map<string, Issue>;
  supplyMW: number;
  demandMW: number;
  closedDoors: number;
  avgAir: number;
  water: number;
  wastewater: number;
  biomass: number;
  ice: number;
  food: number;
  foodDays: number;
  waterDays: number;
  chunks: number;
  /** Living crew members */
  crew: number;
  /** Corpses on the ship */
  corpses: number;
  /** Corpses buried in the sarcophagus and jettisoned through the airlock so far */
  buried: number;
  jettisoned: number;
  /** Jobs not yet done */
  openJobs: number;
  /** Triangles with contamination above 1 % */
  contaminated: number;
  /** Living crew: name, state and needs (0–1), conditions */
  crewInfo: { name: string; state: string; food: number; water: number; rest: number; conditions: string[] }[];
  /** Corpses with their decay stage */
  corpseInfo: { name: string; decay: string }[];
  warnings: string[];
}

export function createSim(ship: Ship, rng: () => number = Math.random): SimState {
  // The crew lives on the ship (saved with it). A ship without a crew gets a new one on its bunks.
  const roster = ship.crewState ?? (ship.crewState = spawnCrew(ship, rng));
  const sim: SimState = {
    time: 0, water: START_WATER, wastewater: 0, biomass: 0, ice: 0, food: START_FOOD,
    air: {}, charge: {}, breaches: [], waterRate: 0,
    crew: roster.crew, corpses: roster.corpses, jobs: roster.jobs, contamination: roster.contamination,
    stats: roster.stats, powered: new Set(), notes: [],
    chunks: [], nextChunkAt: FIRST_CHUNK_S, nextChunkId: 1, rng,
  };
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
export function breachRandom(ship: Ship, sim: SimState, rng: () => number = sim.rng): string | null {
  const hull = ship.hullEdges().filter((e) => !sim.breaches.includes(e));
  if (!hull.length) return null;
  const e = hull[Math.floor(rng() * hull.length)];
  sim.breaches.push(e);
  return e;
}

export function sealBreaches(sim: SimState): void {
  sim.breaches = [];
}

/** Repairs the breach nearest to p (within maxDist squares). Returns the repaired edge or null. */
export function repairBreachAt(sim: SimState, p: Pt, maxDist = 0.6): string | null {
  let best: string | null = null;
  let bestD = maxDist;
  for (const e of sim.breaches) {
    const [a, b] = edgeWorld(e);
    const d = distToSegment(p, a, b);
    if (d < bestD) { bestD = d; best = e; }
  }
  if (best !== null) sim.breaches = sim.breaches.filter((x) => x !== best);
  return best;
}

/** Grabs the ice chunk nearest to p (within maxDist squares). Returns its liters, or 0. */
export function grabChunkAt(sim: SimState, p: Pt, maxDist = 1.5): number {
  let idx = -1;
  let bestD = maxDist;
  sim.chunks.forEach((c, i) => {
    const d = Math.hypot(c.x - p[0], c.y - p[1]);
    if (d < bestD) { bestD = d; idx = i; }
  });
  if (idx < 0) return 0;
  const [chunk] = sim.chunks.splice(idx, 1);
  sim.ice += chunk.liters;
  return chunk.liters;
}

/** Cuts a random intact cable. Returns the cut triangle or null. */
export function cutRandomCable(ship: Ship, rng: () => number = Math.random): string | null {
  const intact = [...ship.cables].filter((k) => !ship.brokenCables.has(k));
  if (!intact.length) return null;
  const k = intact[Math.floor(rng() * intact.length)];
  ship.setCableBroken(k, true);
  return k;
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
 * Everything in the ship that does not change during a simulation run: the cable and pipe networks,
 * the oxygen outlets, the floor neighbors for air exchange and the ship's bounding box. Rebuilt only when the ship changes.
 */
interface Topology {
  rev: number;
  machines: MachineInst[];
  /** Power network id per machine anchor */
  powerMachines: Map<number, MachineInst[]>;
  /** Oxygen network id per cell (pipe, algae tank or outlet footprint) */
  oxyNet: Map<string, number>;
  /** Oxygen outlets per oxygen network */
  outletsOf: Map<number, MachineInst[]>;
  /** Floor neighbors for air exchange: [a, b, edge, isDoor] with a < b, walls excluded */
  pairs: [string, string, string, boolean][];
  /** Bounding box of the floor in world units: x0, y0, x1, y1 */
  box: [number, number, number, number];
}

const topoCache = new WeakMap<Ship, Topology>();

function topology(ship: Ship): Topology {
  const cached = topoCache.get(ship);
  if (cached && cached.rev === ship.revision) return cached;

  const machines = ship.machineList();
  // Power: intact cables and machine footprints
  const condE = new Set<string>();
  for (const k of ship.cables) if (!ship.brokenCables.has(k)) condE.add(k);
  for (const m of machines) for (const k of m.cells) condE.add(k);
  const compE = groups(condE);
  const powerMachines = new Map<number, MachineInst[]>();
  for (const m of machines) {
    const id = compE.get(m.anchor);
    if (id === undefined) continue;
    (powerMachines.get(id) ?? powerMachines.set(id, []).get(id)!).push(m);
  }

  // Oxygen: pipes, algae tank footprints and outlet footprints
  const condO = new Set<string>(ship.pipes);
  for (const m of machines) if (m.type === 'algentank' || m.type === 'o2auslass') for (const k of m.cells) condO.add(k);
  const compO = groups(condO);
  const oxyNet = new Map<string, number>(compO);
  const outletsOf = new Map<number, MachineInst[]>();
  for (const m of machines) {
    if (m.type !== 'o2auslass') continue;
    const id = compO.get(m.anchor);
    if (id !== undefined) (outletsOf.get(id) ?? outletsOf.set(id, []).get(id)!).push(m);
  }

  const pairs: [string, string, string, boolean][] = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of ship.floor) {
    const [i, j, d] = parseCell(k);
    const [x, y] = centroid(i, j, d);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    for (const e of EDGE_INDICES) {
      const nk = cellKey(...neighbor(i, j, d, e));
      if (!ship.floor.has(nk) || nk < k) continue;
      const ek = edgeKey(i, j, d, e);
      if (ship.walls.has(ek)) continue;
      pairs.push([k, nk, ek, ship.doors.has(ek)]);
    }
  }
  const box: [number, number, number, number] = ship.floor.size ? [x0, y0, x1, y1] : [0, 0, 0, 0];

  const topo: Topology = { rev: ship.revision, machines, powerMachines, oxyNet, outletsOf, pairs, box };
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

/** Distance from a point to the box (0 inside). */
function boxDistance(x: number, y: number, box: [number, number, number, number]): number {
  const dx = Math.max(box[0] - x, 0, x - box[2]);
  const dy = Math.max(box[1] - y, 0, y - box[3]);
  return Math.hypot(dx, dy);
}

/** One simulation step of length dt (seconds). */
export function stepSim(ship: Ship, sim: SimState, dt = DT): Report {
  syncSim(ship, sim);
  const topo = topology(ship);
  const insts = topo.machines;
  const issues = new Map<string, Issue>();
  const env: string[] = [];
  const setIssue = (m: MachineInst, level: IssueLevel, reason: string): void => {
    const prev = issues.get(m.anchor);
    if (prev && prev.level === 'fail') return;
    issues.set(m.anchor, { level, text: `${MACHINES[m.type].name}: ${reason}` });
  };

  // ---------- Power ----------
  const powered = new Set<string>();
  const unpowered = new Set<string>();
  let supplyTotal = 0;
  let demandTotal = 0;
  const reactorsWorking = insts.some((m) => m.type === 'reaktor' && m.state !== 'aus');
  for (const members of topo.powerMachines.values()) {
    let supply = 0;
    const consumers: MachineInst[] = [];
    const bats: MachineInst[] = [];
    for (const m of members) {
      if (m.type === 'reaktor') {
        if (m.state === 'aus') continue;
        if (hasCooler(ship, m)) supply += REACTOR_MW;
        else setIssue(m, 'fail', 'no cooling loop in its room, so it gives no power.');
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
    for (const m of consumers) {
      if (!shed.has(m.anchor)) { powered.add(m.anchor); continue; }
      unpowered.add(m.anchor);
      const reason = supply > 0 || stored > 0
        ? `shed because the power is short (priority ${MACHINES[m.type].prio}).`
        : reactorsWorking
          ? 'cut off from every reactor on its circuit. A cable is probably broken.'
          : 'no reactor on its circuit.';
      setIssue(m, 'fail', reason);
    }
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

  // ---------- Water, wastewater, biomass, food, ice ----------
  // Crew: drinking, eating, breathing and sleeping (see crew.ts). Their water is counted in the water rate.
  const waterBefore = sim.water;
  sim.powered = powered;
  sim.notes = [];
  const closed = closedDoorSet(topo, sim.air);
  addRepairJobs(ship, sim, sim.jobs);
  addCorpseJobs(ship, sim.corpses, sim.jobs);
  stepCrew(ship, sim, dt, closed);
  // Hauled ice chunks go into the hangar (their haul jobs finished this step)
  for (const id of sim.hauled ?? []) {
    const i = sim.chunks.findIndex((c) => c.id === id);
    if (i >= 0) sim.ice += sim.chunks.splice(i, 1)[0].liters;
  }
  sim.hauled = [];

  const recyclers = insts.filter((m) => m.type === 'aufbereiter' && m.state === 'aktiv' && powered.has(m.anchor));
  const processed = Math.min(sim.wastewater, (recyclers.length * RECYCLE_CAP_PER_DAY * dt) / DAY_SECONDS);
  sim.wastewater -= processed;
  sim.water += processed * RECYCLE_RATE;

  for (const m of insts) {
    if (!powered.has(m.anchor) || m.state !== 'aktiv') continue;
    if (m.type === 'algentank') {
      sim.biomass += (ALGAE_BIOMASS_PER_DAY * dt) / DAY_SECONDS;
      sim.water -= (ALGAE_WATER_PER_DAY * dt) / DAY_SECONDS;
    } else if (m.type === 'hydro') {
      const want = (HYDRO_BIOMASS_PER_DAY * dt) / DAY_SECONDS;
      const use = Math.min(sim.biomass, want);
      sim.biomass -= use;
      sim.food += use * (HYDRO_FOOD_PER_DAY / HYDRO_BIOMASS_PER_DAY);
      sim.water -= (HYDRO_WATER_PER_DAY * dt) / DAY_SECONDS;
      if (sim.biomass < want) setIssue(m, 'warn', 'no biomass: the algae tanks must run to feed it.');
    } else if (m.type === 'schmelzer') {
      const amt = Math.min(sim.ice, (SMELT_L_PER_DAY * dt) / DAY_SECONDS);
      sim.ice -= amt;
      sim.water += amt;
      if (sim.ice <= 0) setIssue(m, 'warn', 'no ice in the hangar: grab an ice chunk.');
    }
  }
  sim.water = Math.max(0, sim.water);
  sim.food = Math.max(0, sim.food);
  sim.ice = Math.max(0, sim.ice);
  sim.biomass = Math.max(0, sim.biomass);
  const instantRate = ((sim.water - waterBefore) / dt) * DAY_SECONDS;
  sim.waterRate = sim.waterRate * 0.95 + instantRate * 0.05;

  // ---------- Oxygen: tanks feed the powered outlets on their pipe network, consumption, breaches, equalization, doors ----------
  const air = sim.air;
  const keys = Object.keys(air);
  // Running, powered algae tanks per oxygen network
  const producing = new Map<number, MachineInst[]>();
  for (const m of insts) {
    if (m.type !== 'algentank' || m.state !== 'aktiv' || !powered.has(m.anchor)) continue;
    const id = topo.oxyNet.get(m.anchor);
    if (id === undefined) continue;
    (producing.get(id) ?? producing.set(id, []).get(id)!).push(m);
  }
  for (const [id, tanks] of producing) {
    // Powered outlets on the same network release the oxygen into the rooms they stand in
    const outlets = (topo.outletsOf.get(id) ?? []).filter((o) => powered.has(o.anchor));
    if (!outlets.length) {
      for (const t of tanks) setIssue(t, 'fail', 'no oxygen outlet is connected to it by pipes, so the oxygen cannot leave the tank.');
      continue;
    }
    // Production is given in average percentage points, so it scales with the size of the ship.
    // Each outlet releases its share into the whole room it stands in (one triangle would cap at 100 %).
    const total = (tanks.length * ALGAE_O2_PER_DAY * keys.length * dt) / DAY_SECONDS;
    for (const o of outlets) {
      const room = ship.roomAt(o.anchor)?.cells ?? [o.anchor];
      const each = total / outlets.length / room.length;
      for (const k of room) if (air[k] !== undefined) air[k] += each;
    }
  }
  for (const [id, outlets] of topo.outletsOf) {
    if (producing.has(id)) continue;
    for (const o of outlets) if (powered.has(o.anchor)) setIssue(o, 'warn', 'no algae tank is connected to it by pipes, so it has no oxygen to release.');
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
  for (const [k, dl] of delta) air[k] = Math.max(0, air[k] + dl);
  const avgAir = keys.length ? keys.reduce((s, k) => s + air[k], 0) / keys.length : 0;

  // ---------- Contamination from corpses (spreads through rooms and open doors) ----------
  stepContamination(sim.contamination, sim.corpses, topo.pairs, closed, dt);

  // ---------- Ice chunks ----------
  if (ship.floor.size && sim.time >= sim.nextChunkAt) {
    spawnChunk(sim, topo.box);
    const [lo, hi] = CHUNK_INTERVAL_DAYS;
    sim.nextChunkAt = sim.time + (lo + sim.rng() * (hi - lo)) * DAY_SECONDS;
  }
  for (const c of sim.chunks) {
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.ttl -= dt;
  }
  sim.chunks = sim.chunks.filter((c) => c.ttl > 0 && boxDistance(c.x, c.y, topo.box) <= CHUNK_REACH);

  // ---------- Time and reports ----------
  sim.time += dt;
  const waterDays = sim.waterRate < -0.01 ? sim.water / -sim.waterRate : Infinity;
  const living = sim.crew.filter(isAlive).length;
  const foodDays = living ? sim.food / (living * FOOD_PER_PERSON_DAY) : Infinity;

  if (living < sim.crew.length) env.push(`${sim.crew.length - living} crew member(s) dead.`);
  if (sim.corpses.length) env.push(`${sim.corpses.length} corpse(s) on board.`);
  if (sim.breaches.length) env.push(`${sim.breaches.length} breach(es) in the hull: air escapes.`);
  if (closedDoors) env.push(`${closedDoors} bulkhead(s) closed (pressure difference).`);
  if (avgAir < 40) env.push('Air below 40 %.');
  for (const room of ship.rooms()) {
    const avg = room.cells.reduce((s, k) => s + air[k], 0) / room.cells.length;
    if (avg < 30) env.push(`Room with ${room.cells.length} triangles: air at ${avg.toFixed(0)} %.`);
  }
  if (sim.water <= 0) env.push('Out of drinking water.');
  else if (waterDays < 10) env.push(`Water lasts less than 10 days (${waterDays.toFixed(0)}).`);
  if (foodDays < 5) env.push('Food lasts less than 5 days.');
  if (sim.wastewater > 200) env.push('Wastewater piles up: no recycler is running.');
  if (sim.chunks.length && sim.ice < 20) env.push('Ice chunk within reach: grab it with the grab tool (G).');

  const warnings = [...issues.values()].map((i) => i.text).concat(env);

  return {
    day: Math.floor(sim.time / DAY_SECONDS) + 1,
    powered,
    unpowered,
    issues,
    supplyMW: supplyTotal,
    demandMW: demandTotal,
    closedDoors,
    avgAir,
    water: sim.water,
    wastewater: sim.wastewater,
    biomass: sim.biomass,
    ice: sim.ice,
    food: sim.food,
    foodDays,
    waterDays,
    chunks: sim.chunks.length,
    crew: living,
    corpses: sim.corpses.length,
    buried: sim.stats.buried,
    jettisoned: sim.stats.jettisoned,
    openJobs: sim.jobs.length,
    contaminated: Object.values(sim.contamination).filter((x) => x > 1).length,
    crewInfo: sim.crew.filter(isAlive).map((c) => ({
      name: c.name, state: c.state, food: c.food, water: c.water, rest: c.rest,
      conditions: c.conditions.map((x) => x.id),
    })),
    corpseInfo: sim.corpses.map((k) => ({ name: k.name, decay: decayName(k.age) })),
    warnings: [...new Set([...sim.notes, ...warnings])],
  };
}

/** Doors that are closed right now: the pressure difference across them is too large. */
function closedDoorSet(topo: Topology, air: Record<string, number>): Set<string> {
  const closed = new Set<string>();
  for (const [a, b, edge, isDoor] of topo.pairs) {
    if (isDoor && Math.abs((air[b] ?? 0) - (air[a] ?? 0)) > DOOR_CLOSE_DIFF) closed.add(edge);
  }
  return closed;
}

/** A new chunk outside one of the four sides of the bounding box, drifting slowly. */
function spawnChunk(sim: SimState, box: [number, number, number, number]): void {
  const [x0, y0, x1, y1] = box;
  const side = Math.floor(sim.rng() * 4);
  const off = 2.5 + sim.rng() * 2;
  let x: number, y: number;
  if (side === 0) { x = x0 - off; y = y0 + sim.rng() * (y1 - y0); }
  else if (side === 1) { x = x1 + off; y = y0 + sim.rng() * (y1 - y0); }
  else if (side === 2) { x = x0 + sim.rng() * (x1 - x0); y = y0 - off; }
  else { x = x0 + sim.rng() * (x1 - x0); y = y1 + off; }
  const angle = sim.rng() * 2 * Math.PI;
  sim.chunks.push({
    id: sim.nextChunkId++,
    x, y,
    vx: Math.cos(angle) * CHUNK_SPEED,
    vy: Math.sin(angle) * CHUNK_SPEED,
    liters: CHUNK_LITERS,
    ttl: CHUNK_LIFE_DAYS * DAY_SECONDS,
  });
}

export function stateLabel(s: MachineState): string {
  return s === 'aus' ? 'Off' : s === 'bereit' ? 'Standby' : 'Active';
}
