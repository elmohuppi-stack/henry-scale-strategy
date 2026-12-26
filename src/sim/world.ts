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
//  - Air is kept per closed room (walls and doors around it). Algae tanks turn CO2 into O2 in their room.
//    O2 and CO2 tanks are filled and emptied by vents on the O2 and CO2 pipe networks, which need a powered air pump.
//    Open doors exchange gas between rooms; a door closes when the pressure difference is large (see air.ts).
//  - Breaches in the hull let the room behind them lose gas. Each breach can be repaired.
//  - Ice chunks drift within reach of the hull. Grabbing one puts its ice into the hangar.
//  - Every machine that does not work as expected gets an Issue with the reason (see Report.issues).

import { cellKey, centroid, EDGE_INDICES, edgeKey, neighbor, parseCell, type Pt } from './grid';
import { MACHINES, machineLoad, type MachineState } from './machines';
import type { MachineInst, Ship } from './ship';
import { CREW_SIZE, type Corpse, type CrewMember, decayName, ensureRecoverJob, isAlive, spawnCrew, stepCrew } from './crew';
import type { Item } from './items';
import { addCorpseJobs, addRepairJobs, type Job } from './jobs';
import { addMaintenanceJobs, recordCondition, stepCulture, stepWear } from './condition';
import { outputFactor } from './health';
import { stepContamination } from './contam';
import { DAY_SECONDS, FOOD_PER_PERSON_DAY, TANK_CAPACITY } from './constants';
import { ISSUE_LOG_COOLDOWN_S, recordChanges, recordVacuum, roomName, writeLog, type LogEntry } from './log';
import { explain, machineTitle } from './explain';
import { applyGulps, closedDoorSet, levelOf, syncGas, stepAir, CO2_NET_TYPES, O2_NET_TYPES } from './air';
import { airlockStep, type AirlockState } from './airlock';
import { electrolysisStep } from './electrolysis';
import { scenarioStep } from './scenario';
import { directorStep, freshDirector, reactorFactor, type DirectorState } from './events';
import { fireJobs, fireStep } from './fire';
import { CO2_SAFE_MAX, CO2_SUFFOCATE, O2_SUFFOCATE, O2_TARGET_MIN } from './constants';

export { DAY_SECONDS, FOOD_PER_PERSON_DAY, WATER_PER_PERSON_DAY, O2_PER_PERSON_DAY } from './constants';
export const DT = 0.1;
export const REACTOR_MW = 120;
/** Storage capacity of one battery in MWs (megawatt-seconds) */
export const BATTERY_MWS = 200;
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
  /** Breach bursts made by events, for the particles: the edge and the sim time (SM6 phase 9). Not saved. */
  bursts?: { edge: string; t: number }[];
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
  /** Air (see air.ts): O2 and CO2 amounts per closed room, keyed by the room's anchor */
  o2: Record<string, number>;
  co2: Record<string, number>;
  /** Room anchor per floor triangle at the last air sync */
  roomOf: Record<string, string>;
  /** Gas per O2 or CO2 tank (anchor → amount) */
  tanks: Record<string, number>;
  tankGas: Record<string, 'o2' | 'co2'>;
  /** Vent hysteresis state (anchor → moving gas) */
  ventOn: Record<string, boolean>;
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
  /** Every item in the game, by uid (equipment E1); shared with ship.crewState */
  items: Record<number, Item>;
  /** Item uids held in each storage machine, by anchor (equipment E1; replaces the suit lockers); shared with ship.crewState */
  storage: Record<string, number[]>;
  /** Airlock cycles by room anchor (SM6 phase 7); not saved */
  airlocks: Record<string, AirlockState>;
  /** Airlock doors open now (SM6 phase 7); not saved */
  airlockOpen: Set<string>;
  /** Door edges closed at the last air step (not saved: for drawing the doors open or shut) */
  closedEdges?: string[];
  /** Electrolysers running now, by anchor (SM6 phase 8); not saved */
  electroOn: Record<string, boolean>;
  /** Electrolysers that the tanks and water ask to run, by anchor (SM6 phase 8); not saved */
  electroWant: Record<string, boolean>;
  /** Fire (SM6 phase 10): intensity per burning triangle, scorch marks, burn timers and who was burned this fire (not saved apart from fire and scorch) */
  fire: Record<string, number>;
  scorch: Record<string, number>;
  burnAcc?: Record<number, number>;
  burnedNow?: number[];
  /** The event director (SM6 phase 9); saved in the roster */
  director: DirectorState;
  /** Contamination in percent per floor triangle */
  contamination: Record<string, number>;
  /** Counts of corpses buried and jettisoned */
  stats: { buried: number; jettisoned: number };
  /** Machines with power in the last step (set by stepSim) */
  powered: Set<string>;
  /** Notes from the crew about failed jobs; cleared every step */
  notes: string[];
  /** The ship log (SM6 phase 1): the same array as the crew roster's */
  log: LogEntry[];
  /** Increases with every log write, so the UI redraws only then (not saved) */
  logRev: number;
  /** Breaches and cut cables as of the last step, to find what changed (not saved; absent = as now) */
  seenBreaches?: string[];
  seenCut?: string[];
  /** Open-to-space edges as of the last step, to log changes (not saved) */
  seenOpen?: string[];
  /** Rooms in vacuum (anchors) after the last air step (not saved) */
  vacuum: string[];
  /** Rooms in vacuum as of the last step, to log changes (not saved) */
  vacuumSeen?: string[];
  /** Machine conditions as of the last step, to log breakdowns (not saved) */
  seenCond: Record<string, number>;
  /** Seconds each living machine has gone without what it needs (not saved) */
  starve: Record<string, number>;
  /** Finished upkeep jobs to log at the end of the step (not saved) */
  finished: { title: string; text: string }[];
  /** Ship warnings as of the last step: a warning is logged when it first appears (not saved) */
  warnSeen: string[];
  /** The last game day logged (not saved) */
  lastDay: number;
  /** When each machine's failure was last logged, in game seconds (not saved) */
  issueLogAt: Record<string, number>;
  /** Machines failing in the last step: a failure is logged when it starts, then once a game day while it lasts (SM6 phase 11) */
  issueOn: Record<string, boolean>;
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
  /** Load shed by the grid this step (MW); zero when supply covers demand */
  shedMW: number;
  demandMW: number;
  closedDoors: number;
  /** Average O2 level (kPa) and CO2 level (kPa) over the ship */
  avgO2: number;
  avgCO2: number;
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
  /** Gas stored in the O2 and CO2 tanks, and their capacity */
  o2Stored: number;
  o2Capacity: number;
  co2Stored: number;
  co2Capacity: number;
  /** Crew members alive and in all (the dead included) */
  crewTotal: number;
  /** The log revision (see SimState.logRev) */
  logRev: number;
  /** Rooms with a breach or open plating, and rooms in vacuum (anchors) (SM6 phase 2) */
  exposed: string[];
  vacuum: string[];
}

export function createSim(ship: Ship, rng: () => number = Math.random): SimState {
  // The crew lives on the ship (saved with it). A ship without a crew gets a new one on its bunks.
  const roster = ship.crewState ?? (ship.crewState = spawnCrew(ship, rng));
  const sim: SimState = {
    time: 0, water: START_WATER, wastewater: 0, biomass: 0, ice: 0, food: START_FOOD,
    o2: {}, co2: {}, roomOf: {}, tanks: {}, tankGas: {}, ventOn: {}, charge: {}, breaches: [], waterRate: 0,
    crew: roster.crew, corpses: roster.corpses, jobs: roster.jobs, contamination: roster.contamination,
    items: roster.items, storage: roster.storage, airlocks: {}, airlockOpen: new Set(), electroOn: {}, electroWant: {}, director: roster.director ??= freshDirector(), fire: roster.fire ??= {}, scorch: roster.scorch ??= {}, burnAcc: {}, burnedNow: [],
    stats: roster.stats, powered: new Set(), notes: [],
    log: roster.log ?? (roster.log = []), logRev: 0, seenOpen: ship.openEdges(), vacuum: [],
    warnSeen: [], lastDay: 0, issueLogAt: {}, issueOn: {},
    seenCond: Object.fromEntries(ship.machineList().map((m) => [m.anchor, ship.conditionOf(m.anchor)])),
    starve: {}, finished: [],
    chunks: [], nextChunkAt: FIRST_CHUNK_S, nextChunkId: 1, rng,
  };
  syncSim(ship, sim);
  return sim;
}

/** Syncs air, batteries and breaches with the ship (after changes to the build). */
export function syncSim(ship: Ship, sim: SimState): void {
  if (sim.rev === ship.revision) return;
  syncGas(ship, sim);
  const bats = new Set([...ship.machines].filter(([, t]) => t === 'batterie').map(([a]) => a));
  for (const a of bats) if (sim.charge[a] === undefined) sim.charge[a] = 0;
  for (const a of Object.keys(sim.charge)) if (!bats.has(a)) delete sim.charge[a];
  if (sim.breaches.length) sim.breaches = sim.breaches.filter((sq) => ship.isWallSquare(sq));
  sim.rev = ship.revision;
}

/** Opens a breach on a random wall square that touches room floor and empty space. Returns the square or null. */
export function breachRandom(ship: Ship, sim: SimState, rng: () => number = sim.rng): string | null {
  const open = ship.breachCandidates().filter((sq) => !sim.breaches.includes(sq));
  if (!open.length) return null;
  const sq = open[Math.floor(rng() * open.length)];
  sim.breaches.push(sq);
  return sq;
}

export function sealBreaches(sim: SimState): void {
  sim.breaches = [];
}

/** Repairs the breach nearest to p (within maxDist squares of its centre). Returns the repaired square or null. */
export function repairBreachAt(sim: SimState, p: Pt, maxDist = 0.8): string | null {
  let best: string | null = null;
  let bestD = maxDist;
  for (const sq of sim.breaches) {
    const [i, j] = sq.split(',').map(Number);
    const d = Math.hypot(p[0] - (i + 0.5), p[1] - (j + 0.5));
    if (d < bestD) { bestD = d; best = sq; }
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
  /** O2 network id per cell (O2 pipes and the footprints of O2 machines) */
  o2Net: Map<string, number>;
  /** CO2 network id per cell */
  co2Net: Map<string, number>;
  /** Doors with the anchors of the rooms on both sides: [edge, anchorA, anchorB] */
  doorRooms: [string, string, string][];
  /** Floor neighbors for contamination: [a, b, edge, isDoor] with a < b, walls excluded */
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

  // Air: the O2 and CO2 pipe networks (pipes and the footprints of the machines on each network)
  const condO = new Set<string>(ship.pipes);
  const condC = new Set<string>(ship.co2Pipes);
  for (const m of machines) {
    if (O2_NET_TYPES.has(m.type)) for (const k of m.cells) condO.add(k);
    if (CO2_NET_TYPES.has(m.type)) for (const k of m.cells) condC.add(k);
  }
  const o2Net = groups(condO);
  const co2Net = groups(condC);

  const pairs: [string, string, string, boolean][] = [];
  const doorRooms: [string, string, string][] = [];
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
      if (ship.wallOnEdge(ek)) continue;
      pairs.push([k, nk, ek, ship.doorOnEdge(ek) !== null]);
    }
  }
  // A door group is crossed along its line (triangle-tiles §3.5): from the room on one end, through the door squares,
  // into the room on the other end. Each end's door side is one door edge.
  const acrossSquare = (i: number, j: number, d: number): [number, number] => {
    const [ni, nj] = neighbor(i, j, d, 2);
    return [ni, nj];
  };
  for (const sq of ship.doorGroups.keys()) {
    const [i, j] = sq.split(',').map(Number);
    for (let d = 0; d < 4; d++) {
      const near = cellKey(...neighbor(i, j, d, 2));
      const [ni, nj] = acrossSquare(i, j, d);
      if (ship.doorGroups.has(`${ni},${nj}`)) continue; // the side faces the door line itself
      const opp = (d + 2) % 4;
      let cur: [number, number] = [i, j];
      let next = acrossSquare(cur[0], cur[1], opp);
      while (ship.doorGroups.has(`${next[0]},${next[1]}`)) { cur = next; next = acrossSquare(cur[0], cur[1], opp); }
      const far = cellKey(...neighbor(cur[0], cur[1], opp, 2));
      const ra = ship.roomAt(near), rb = ship.roomAt(far);
      if (ra && rb) doorRooms.push([edgeKey(i, j, d, 2), ra.anchor, rb.anchor]);
    }
  }
  const box: [number, number, number, number] = ship.floor.size ? [x0, y0, x1, y1] : [0, 0, 0, 0];

  const topo: Topology = { rev: ship.revision, machines, powerMachines, o2Net, co2Net, doorRooms, pairs, box };
  topoCache.set(ship, topo);
  return topo;
}

/** A cooling loop in the same room that is not off. */
function hasCooler(ship: Ship, m: MachineInst): boolean {
  const room = ship.roomAt(m.anchor);
  return !!room && room.machines.some((a) => {
    const x = ship.machineAt(a);
    return x?.type === 'kuehler' && x.state !== 'aus' && outputFactor(ship.conditionOf(x.anchor)) > 0;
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
  const prevBreaches = sim.breaches.length;
  const hadFire = Object.keys(sim.fire ?? {}).length > 0;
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
  // An electrolyser draws no power unless the tanks and water ask for O2 (SM6 phase 8)
  const loadOf = (m: MachineInst): number => (m.type === 'elektrolyse' && !sim.electroWant[m.anchor]
    ? 0 : machineLoad(m.type, m.state));
  const powered = new Set<string>();
  const unpowered = new Set<string>();
  let supplyTotal = 0;
  /** Load the grid sheds this step (MW): the demand that could not be supplied (SM6 phase 12 balance metric) */
  let shedMW = 0;
  let demandTotal = 0;
  const reactorsWorking = insts.some((m) => m.type === 'reaktor' && m.state !== 'aus');
  for (const members of topo.powerMachines.values()) {
    let supply = 0;
    const consumers: MachineInst[] = [];
    const bats: MachineInst[] = [];
    for (const m of members) {
      if (m.type === 'reaktor') {
        if (m.state === 'aus') continue;
        const f = outputFactor(ship.conditionOf(m.anchor));
        if (f === 0) setIssue(m, 'fail', 'broken: it stopped and needs a repair.');
        else if (hasCooler(ship, m)) supply += REACTOR_MW * f * reactorFactor(sim.director, m.anchor);
        else setIssue(m, 'fail', 'no cooling loop in its room, so it gives no power.');
      } else if (m.type === 'batterie') {
        if (outputFactor(ship.conditionOf(m.anchor)) > 0) bats.push(m);
      } else if (loadOf(m) > 0) {
        // A broken machine stops and draws no power
        if (outputFactor(ship.conditionOf(m.anchor)) > 0) consumers.push(m);
        else setIssue(m, 'fail', 'broken: it stopped and needs a repair.');
      }
    }
    const stored = bats.reduce((s, b) => s + (sim.charge[b.anchor] ?? 0), 0);
    let demand = consumers.reduce((s, m) => s + loadOf(m), 0);
    const available = supply + stored / dt;
    // Shut down: high priority number first, then by anchor for stability
    const order = [...consumers].sort((a, b) => MACHINES[b.type].prio - MACHINES[a.type].prio || (a.anchor < b.anchor ? -1 : 1));
    const shed = new Set<string>();
    for (const m of order) {
      if (demand <= available) break;
      demand -= loadOf(m);
      shedMW += loadOf(m);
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
  recordChanges(ship, sim);
  recordCondition(ship, sim);
  airlockStep(ship, sim, dt);
  const closed = closedDoorSet(topo.doorRooms, sim, ship);
  addRepairJobs(ship, sim, sim.jobs);
  addCorpseJobs(ship, sim.corpses, sim.jobs, (k) => ensureRecoverJob(ship, sim, k));
  addMaintenanceJobs(ship, sim.jobs);
  fireJobs(ship, sim, sim.jobs);
  const gulps = stepCrew(ship, sim, dt, closed);
  for (const n of sim.notes) writeLog(sim, { cat: 'job', sev: 'warn', title: 'Job failed', text: n });
  for (const f of sim.finished) writeLog(sim, { cat: 'job', sev: 'info', title: f.title, text: f.text });
  sim.finished = [];
  // Hauled ice chunks go into the hangar (their haul jobs finished this step)
  for (const id of sim.hauled ?? []) {
    const i = sim.chunks.findIndex((c) => c.id === id);
    if (i >= 0) sim.ice += sim.chunks.splice(i, 1)[0].liters;
  }
  sim.hauled = [];

  const recyclers = insts.filter((m) => m.type === 'aufbereiter' && m.state === 'aktiv' && powered.has(m.anchor));
  const recycling = recyclers.reduce((s, m) => s + outputFactor(ship.conditionOf(m.anchor)), 0);
  const processed = Math.min(sim.wastewater, (recycling * RECYCLE_CAP_PER_DAY * dt) / DAY_SECONDS);
  sim.wastewater -= processed;
  sim.water += processed * RECYCLE_RATE;

  for (const m of insts) {
    if (!powered.has(m.anchor) || m.state !== 'aktiv') continue;
    if (m.type === 'hydro') {
      const eff = outputFactor(ship.conditionOf(m.anchor)) * ship.cultureOf(m.anchor);
      const want = (HYDRO_BIOMASS_PER_DAY * dt * eff) / DAY_SECONDS;
      const use = Math.min(sim.biomass, want);
      sim.biomass -= use;
      sim.food += use * (HYDRO_FOOD_PER_DAY / HYDRO_BIOMASS_PER_DAY);
      sim.water -= (HYDRO_WATER_PER_DAY * dt * eff) / DAY_SECONDS;
      if (sim.biomass < want) setIssue(m, 'warn', 'no biomass: the algae tanks must run to feed it.');
    } else if (m.type === 'schmelzer') {
      const amt = Math.min(sim.ice, (SMELT_L_PER_DAY * dt * outputFactor(ship.conditionOf(m.anchor))) / DAY_SECONDS);
      sim.ice -= amt;
      sim.water += amt;
      if (sim.ice <= 0) setIssue(m, 'warn', 'no ice in the hangar: grab an ice chunk.');
    }
  }
  electrolysisStep(ship, sim, topo.o2Net, powered, dt);
  sim.water = Math.max(0, sim.water);
  sim.food = Math.max(0, sim.food);
  sim.ice = Math.max(0, sim.ice);
  sim.biomass = Math.max(0, sim.biomass);
  const instantRate = ((sim.water - waterBefore) / dt) * DAY_SECONDS;
  sim.waterRate = sim.waterRate * 0.95 + instantRate * 0.05;

  // ---------- Air: rooms, algae, vents and tanks, breaches, doors (see air.ts) ----------
  const air = stepAir(ship, sim, { o2: topo.o2Net, co2: topo.co2Net }, topo.doorRooms, powered, setIssue, dt, sim.breaches);
  applyGulps(ship, sim, gulps);
  fireStep(ship, sim, dt, closedDoorSet(topo.doorRooms, sim, ship));
  for (const g of gulps) {
    if (!g.name) continue;
    writeLog(sim, { cat: 'system', sev: 'info', title: 'Air lost', cell: g.from, text: `Air escaped from the ${roomName(ship, g.from)} when ${g.name} crossed into the ${roomName(ship, g.to)}.` });
  }
  sim.vacuum = air.vacuum;
  recordVacuum(ship, sim);
  stepCulture(ship, sim, powered, dt);
  stepWear(ship, powered, dt);
  directorStep(ship, sim, dt);
  const closedDoors = air.closedDoors;
  sim.closedEdges = air.closedEdges;
  // Algae tanks: their water and biomass follow how fully they ran (CO2 available in their room)
  for (const f of air.algae.values()) {
    sim.biomass += (ALGAE_BIOMASS_PER_DAY * dt * f) / DAY_SECONDS;
    sim.water -= (ALGAE_WATER_PER_DAY * dt * f) / DAY_SECONDS;
  }
  sim.water = Math.max(0, sim.water); // the algae take what is there, never less than zero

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
  env.push(...air.notes);
  if (closedDoors) env.push(`${closedDoors} bulkhead(s) closed (pressure difference).`);
  if (air.avgO2 < O2_TARGET_MIN) env.push(`Oxygen below ${O2_TARGET_MIN} kPa on average (${air.avgO2.toFixed(1)}).`);
  if (air.avgCO2 > CO2_SAFE_MAX) env.push(`CO2 above ${CO2_SAFE_MAX} kPa on average (${air.avgCO2.toFixed(2)}).`);
  for (const room of ship.rooms()) {
    const o2 = levelOf(sim, 'o2', room.anchor, room.cells.length);
    const co2 = levelOf(sim, 'co2', room.anchor, room.cells.length);
    if (o2 < O2_SUFFOCATE) env.push(`Room with ${room.cells.length} triangles: O2 at ${o2.toFixed(1)} kPa.`);
    if (co2 > CO2_SUFFOCATE) env.push(`Room with ${room.cells.length} triangles: CO2 at ${co2.toFixed(1)} kPa.`);
  }
  if (sim.water <= 0) env.push('Out of drinking water.');
  else if (waterDays < 10) env.push('Water lasts less than 10 days.');
  if (foodDays < 5) env.push('Food lasts less than 5 days.');
  if (sim.wastewater > 200) env.push('Wastewater piles up: no recycler is running.');
  if (sim.chunks.length && sim.ice < 20) env.push('Ice chunk within reach: grab it with the grab tool (G).');

  for (const w of env) if (!sim.warnSeen.includes(w)) writeLog(sim, { cat: 'system', sev: 'warn', title: 'Warning', text: w });
  sim.warnSeen = [...env];

  const warnings = [...issues.values()].map((i) => i.text).concat(env);
  const o2Tanks = Object.entries(sim.tanks).filter(([a]) => sim.tankGas[a] === 'o2');
  const co2Tanks = Object.entries(sim.tanks).filter(([a]) => sim.tankGas[a] === 'co2');

  const rep: Report = {
    day: Math.floor(sim.time / DAY_SECONDS) + 1,
    powered,
    unpowered,
    issues,
    supplyMW: supplyTotal,
    shedMW,
    demandMW: demandTotal,
    closedDoors,
    avgO2: air.avgO2,
    avgCO2: air.avgCO2,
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
    o2Stored: o2Tanks.reduce((s, [, v]) => s + v, 0),
    o2Capacity: o2Tanks.length * TANK_CAPACITY,
    co2Stored: co2Tanks.reduce((s, [, v]) => s + v, 0),
    co2Capacity: co2Tanks.length * TANK_CAPACITY,
    crewTotal: sim.crew.length,
    logRev: sim.logRev,
    exposed: air.exposed,
    vacuum: air.vacuum,
  };

  if (rep.day !== sim.lastDay) {
    sim.lastDay = rep.day;
    writeLog(sim, { cat: 'day', sev: 'info', title: `Day ${rep.day}`, text: `Day ${rep.day} begins.` });
  }
  // Machine failures, with their cause; the same machine is logged again only after the cooldown
  const failing: Record<string, boolean> = {};
  for (const [anchor, issue] of issues) {
    if (issue.level !== 'fail') continue;
    failing[anchor] = true;
    const since = sim.time - (sim.issueLogAt[anchor] ?? -Infinity);
    // A new failure is logged after the short cooldown (no flicker); one that lasts is repeated once per game day
    if (sim.issueOn[anchor] ? since < DAY_SECONDS : since < ISSUE_LOG_COOLDOWN_S) continue;
    sim.issueLogAt[anchor] = sim.time;
    writeLog(sim, { cat: 'system', sev: 'warn', title: machineTitle(ship, anchor), anchor, text: explain(ship, sim, rep, anchor).slice(0, 2).join(' ') });
  }
  sim.issueOn = failing;
  // The scenario checks the goal and the loss after the step (SM6 phase 11); the loss is checked first
  scenarioStep(ship, sim, rep, prevBreaches, hadFire);
  return rep;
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
