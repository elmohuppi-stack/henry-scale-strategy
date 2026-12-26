// Air per closed room (docs/Oxygen_overhaul_plan.md, phases 1 and 2).
// Each room (walls and doors around it, see ship.rooms()) holds one O2 amount and one CO2 amount.
// Units: kPa × triangles, so the room's level in kPa is the amount divided by its number of triangles.
//
// Per step: running algae tanks turn CO2 into O2 in their own room; O2 and CO2 tanks are filled and emptied
// by the vents on their pipe network (only with a powered, active air pump on that network); breaches leak
// their room; open doors exchange gas between rooms, closed doors (too large a pressure difference) do not.

import type { MachineInst, Room, Ship } from './ship';
import {
  ALGAE_CO2_LOW, ALGAE_CO2_ON, ALGAE_CO2_TARGET_MIN, ALGAE_RATE_PER_DAY, CO2_STANDARD, CO2_SAFE_MAX,
  CO2_SUFFOCATE, DAY_SECONDS, DOOR_CLOSE_KPA, DOOR_FLOW_K, O2_SAFE_MAX, O2_STANDARD, O2_SUFFOCATE, O2_TARGET_MIN,
  START_CO2_TANK, START_O2_TANK, TANK_CAPACITY, MAX_LOSS, LEAK_POINT_LOSS, VACUUM_KPA,
} from './constants';
import { outputFactor } from './health';
import { cellKey, subTiles, touching } from './grid';
import type { Gulp } from './path';
import { DOOR_GULP_TRI } from './constants';

export type Gas = 'o2' | 'co2';
export type AirIssueLevel = 'warn' | 'fail';
export type AirSetIssue = (m: MachineInst, level: AirIssueLevel, reason: string) => void;

/** The part of the simulation state that holds air. SimState satisfies it. */
export interface AirState {
  /** Fire intensity per burning triangle (SM6 phase 10); absent: no fire */
  fire?: Record<string, number>;
  /** O2 amount per room (keyed by the room's anchor) */
  o2: Record<string, number>;
  /** CO2 amount per room */
  co2: Record<string, number>;
  /** Room anchor per floor triangle at the last sync (used to carry gas over when rooms change) */
  roomOf: Record<string, string>;
  /** Gas stored per O2 or CO2 tank (keyed by the tank's anchor) */
  tanks: Record<string, number>;
  /** Which gas each tank holds (kept so that a removed tank can release its gas into the room) */
  tankGas?: Record<string, Gas>;
  /** Hysteresis state per vent (keyed by the vent's anchor): true while it is moving gas */
  ventOn: Record<string, boolean>;
  /** Airlock doors that are open now (SM6 phase 7); set by the airlock step */
  airlockOpen?: Set<string>;
  water: number;
}

/** Pipe networks: the group id per triangle, for each gas (see world.ts topology). */
export interface AirNets {
  o2: Map<string, number>;
  co2: Map<string, number>;
}

/** Gas machine types by function. */
export const O2_INJECT = 'o2auslass';
export const O2_EXTRACT = 'o2ansaug';
export const CO2_INJECT = 'co2einlass';
export const CO2_EXTRACT = 'co2ansaug';
export const TANK_OF: Record<Gas, string> = { o2: 'o2tank', co2: 'co2tank' };
export const PUMP = 'luftpumpe';
export const TERMINAL = 'terminal';
/** Machine types on each gas's pipe network (the pump is on both) */
export const O2_NET_TYPES = new Set([O2_INJECT, O2_EXTRACT, TANK_OF.o2, PUMP, TERMINAL, 'elektrolyse']);
export const CO2_NET_TYPES = new Set([CO2_INJECT, CO2_EXTRACT, TANK_OF.co2, PUMP, TERMINAL]);

const STANDARD: Record<Gas, number> = { o2: O2_STANDARD, co2: CO2_STANDARD };
/** Injectors turn on below this level; extractors above it (per gas) */
const ON_BELOW: Record<Gas, number> = { o2: O2_TARGET_MIN, co2: ALGAE_CO2_ON };
const ON_ABOVE: Record<Gas, number> = { o2: O2_SAFE_MAX, co2: CO2_SAFE_MAX };

/** The level an injector fills a room to: standard, except the algae center's CO2 inlet */
function fillTo(type: string, gas: Gas): number {
  return type === CO2_INJECT ? ALGAE_CO2_TARGET_MIN : STANDARD[gas];
}

/** Room level (kPa) of gas in the room with anchor `anchor` and `size` triangles. */
export function levelOf(sim: AirState, gas: Gas, anchor: string, size: number): number {
  return size ? (sim[gas][anchor] ?? 0) / size : 0;
}

/** Level (kPa) of gas at a triangle: the value of its room. 0 outside the ship. */
export function levelAt(ship: Ship, sim: AirState, cell: string, gas: Gas): number {
  const room = ship.roomAt(cell);
  return room ? levelOf(sim, gas, room.anchor, room.cells.length) : 0;
}

/** Crew leave a triangle with too little O2 or too much CO2 (suffocation limits), or with too much O2 once poisoned. */
export function badAir(ship: Ship, sim: AirState, cell: string, poisoned = false): boolean {
  const o2 = levelAt(ship, sim, cell, 'o2');
  return o2 < O2_SUFFOCATE || levelAt(ship, sim, cell, 'co2') > CO2_SUFFOCATE || (poisoned && o2 > O2_SAFE_MAX);
}

/** A triangle to go to: O2 between the suffocation and the poisoning limits, CO2 below the suffocation limit. */
export function breathable(ship: Ship, sim: AirState, cell: string): boolean {
  const o2 = levelAt(ship, sim, cell, 'o2');
  return o2 >= O2_SUFFOCATE && o2 <= O2_SAFE_MAX && levelAt(ship, sim, cell, 'co2') < CO2_SUFFOCATE;
}

/** The rooms behind the breaches: the rooms whose floor touches a breached square's wall tiles. */
export function breachedRooms(ship: Ship, breaches: string[]): Set<string> {
  const out = new Set<string>();
  for (const sq of breaches) {
    const [i, j] = sq.split(',').map(Number);
    for (const t of subTiles(i, j)) {
      const c = cellKey(...t);
      if (!ship.wallTiles.has(c)) continue;
      for (const n of touching(c)) {
        if (!ship.floor.has(n)) continue;
        const room = ship.roomAt(n);
        if (room) out.add(room.anchor);
      }
    }
  }
  return out;
}

/**
 * Exposure per room: its leak points (triangle-tiles §3.3, with breached wall squares counted as space) and the
 * breaches next to it. Only rooms with at least one hole appear.
 */
export function exposureOf(ship: Ship, breaches: string[]): Map<string, { breaches: number; open: number }> {
  const out = new Map<string, { breaches: number; open: number }>();
  for (const [anchor, leaks] of ship.leaksWith(breaches)) out.set(anchor, { breaches: 0, open: leaks });
  for (const sq of breaches) {
    for (const anchor of breachedRooms(ship, [sq])) {
      const ex = out.get(anchor) ?? { breaches: 0, open: 0 };
      ex.breaches++;
      out.set(anchor, ex);
    }
  }
  return out;
}

/** The System Terminals on one gas's network, and the network groups where one is powered and active. */
function terminalsOn(machines: MachineInst[], net: Map<string, number>, powered: Set<string>): { list: MachineInst[]; working: Set<number> } {
  const list: MachineInst[] = [];
  const working = new Set<number>();
  for (const m of machines) {
    if (m.type !== TERMINAL) continue;
    const g = net.get(m.anchor);
    if (g === undefined) continue;
    list.push(m);
    if (powered.has(m.anchor) && m.state === 'aktiv') working.add(g);
  }
  return { list, working };
}

/**
 * Brings the gas state in line with the ship. When the rooms change (walls, doors, floor), each new room
 * takes over the gas of the triangles it now holds: the sum of their old levels. New triangles start at standard.
 */
export function syncGas(ship: Ship, sim: AirState): void {
  // Each old room's gas is shared among the cells of it that are still floor (a wall that splits a room keeps its gas)
  const survivors = new Map<string, number>();
  for (const room of ship.rooms()) for (const k of room.cells) {
    const old = sim.roomOf[k];
    if (old !== undefined) survivors.set(old, (survivors.get(old) ?? 0) + 1);
  }
  const o2: Record<string, number> = {};
  const co2: Record<string, number> = {};
  const roomOf: Record<string, string> = {};
  for (const room of ship.rooms()) {
    let sumO2 = 0, sumCo2 = 0;
    for (const k of room.cells) {
      roomOf[k] = room.anchor;
      const old = sim.roomOf[k];
      if (old === undefined) { sumO2 += O2_STANDARD; sumCo2 += CO2_STANDARD; continue; }
      const n = survivors.get(old) ?? 1;
      sumO2 += (sim.o2[old] ?? 0) / n;
      sumCo2 += (sim.co2[old] ?? 0) / n;
    }
    o2[room.anchor] = sumO2;
    co2[room.anchor] = sumCo2;
  }
  sim.o2 = o2;
  sim.co2 = co2;
  sim.roomOf = roomOf;

  const tanks: Record<string, number> = {};
  const tankGas: Record<string, Gas> = {};
  const vents: Record<string, boolean> = {};
  for (const m of ship.machineList()) {
    const gas = gasOfTank(m.type);
    if (gas) {
      tankGas[m.anchor] = gas;
      tanks[m.anchor] = sim.tanks[m.anchor] ?? (gas === 'o2' ? START_O2_TANK : START_CO2_TANK);
    } else if (m.type === O2_INJECT || m.type === O2_EXTRACT || m.type === CO2_INJECT || m.type === CO2_EXTRACT) {
      vents[m.anchor] = sim.ventOn[m.anchor] ?? false;
    }
  }
  // A tank that is gone gives its gas to the room it stood in (nothing is lost while the floor is still there)
  for (const [anchor, amount] of Object.entries(sim.tanks)) {
    if (tanks[anchor] !== undefined) continue;
    const gas = sim.tankGas?.[anchor];
    const room = gas ? ship.roomAt(anchor) : undefined;
    if (gas && room) sim[gas][room.anchor] = (sim[gas][room.anchor] ?? 0) + amount;
  }
  sim.tanks = tanks;
  sim.tankGas = tankGas;
  sim.ventOn = vents;
}

/** A fresh gas state for a ship: every room at standard levels, no tanks running yet. Used by tests and tools. */
export function emptyAir(ship: Ship): AirState {
  const st: AirState = { o2: {}, co2: {}, roomOf: {}, tanks: {}, tankGas: {}, ventOn: {}, water: 0 };
  syncGas(ship, st);
  return st;
}

/** Gas value of a tank's network: the machine's gas, or null for other machines. */
function gasOfTank(type: string): Gas | null {
  return type === TANK_OF.o2 ? 'o2' : type === TANK_OF.co2 ? 'co2' : null;
}

/** Rooms of the ship by anchor. */
function roomsByAnchor(ship: Ship): Map<string, Room> {
  return new Map(ship.rooms().map((r) => [r.anchor, r]));
}

/**
 * Doors that are closed right now: the total pressure (O2 + CO2 level) differs by more than DOOR_CLOSE_KPA
 * between the two rooms. `doorRooms` = [edge, anchorA, anchorB].
 */
export function closedDoorSet(doorRooms: [string, string, string][], sim: AirState, ship: Ship): Set<string> {
  const rooms = roomsByAnchor(ship);
  const closed = new Set<string>();
  for (const [edge, a, b] of doorRooms) {
    if (ship.doorOnEdge(edge)?.airlock) {
      // Airlock doors are shut by their cycle, not by the pressure difference
      if (!sim.airlockOpen?.has(edge)) closed.add(edge);
      continue;
    }
    // Sealed rooms (SM6 phase 10): their doors stay closed
    if (ship.sealedRooms.has(a) || ship.sealedRooms.has(b)) { closed.add(edge); continue; }
    const ra = rooms.get(a), rb = rooms.get(b);
    if (!ra || !rb) continue;
    const pa = levelOf(sim, 'o2', a, ra.cells.length) + levelOf(sim, 'co2', a, ra.cells.length);
    const pb = levelOf(sim, 'o2', b, rb.cells.length) + levelOf(sim, 'co2', b, rb.cells.length);
    if (Math.abs(pa - pb) > DOOR_CLOSE_KPA) closed.add(edge);
  }
  return closed;
}

export interface AirStep {
  closedDoors: number;
  /** The door edges that are closed this step (pressure or sealed), for drawing */
  closedEdges: string[];
  /** Algae tanks: the share of their full rate that they ran at this step (0–1), by anchor */
  algae: Map<string, number>;
  avgO2: number;
  avgCO2: number;
  /** Warnings for the ship about the System Terminals */
  notes: string[];
  /** Rooms with a breach or open plating (anchors) */
  exposed: string[];
  /** Rooms in vacuum at the end of the step (anchors): total pressure below VACUUM_KPA */
  vacuum: string[];
}

/**
 * One air step (after the crew has breathed). `powered` is the set of anchors with power this step.
 * `doorRooms` lists each door with the rooms on both sides.
 */
/** Moves the gas of the gulps made at pressure-closed doors: from the higher-pressure room to the lower (SM6 phase 5). */
export function applyGulps(ship: Ship, sim: AirState, gulps: Gulp[]): void {
  for (const g of gulps) {
    const ra = ship.roomAt(g.from);
    const rb = ship.roomAt(g.to);
    if (!ra || !rb || ra.anchor === rb.anchor) continue;
    const pa = levelOf(sim, 'o2', ra.anchor, ra.cells.length) + levelOf(sim, 'co2', ra.anchor, ra.cells.length);
    const pb = levelOf(sim, 'o2', rb.anchor, rb.cells.length) + levelOf(sim, 'co2', rb.anchor, rb.cells.length);
    const [from, to] = pa >= pb ? [ra, rb] : [rb, ra];
    for (const gas of ['o2', 'co2'] as Gas[]) {
      const move = Math.min(levelOf(sim, gas, from.anchor, from.cells.length) * DOOR_GULP_TRI, sim[gas][from.anchor] ?? 0);
      sim[gas][from.anchor] = (sim[gas][from.anchor] ?? 0) - move;
      sim[gas][to.anchor] = (sim[gas][to.anchor] ?? 0) + move;
    }
  }
}

export function stepAir(
  ship: Ship, sim: AirState, nets: AirNets, doorRooms: [string, string, string][],
  powered: Set<string>, setIssue: AirSetIssue, dt: number, breaches: string[],
): AirStep {
  const machines = ship.machineList();
  const algae = new Map<string, number>();

  // ---------- Algae: CO2 becomes O2 in the algae tank's own room ----------
  for (const m of machines) {
    if (m.type !== 'algentank' || m.state !== 'aktiv' || !powered.has(m.anchor)) continue;
    const room = ship.roomAt(m.anchor);
    if (!room) continue;
    if (sim.water <= 0) { setIssue(m, 'fail', 'missing water: the algae stop.'); continue; }
    const size = room.cells.length;
    const co2 = levelOf(sim, 'co2', room.anchor, size);
    if (co2 < ALGAE_CO2_LOW) setIssue(m, 'warn', `missing CO2 (${co2.toFixed(2)} kPa in the room): the algae need more.`);
    // Condition and culture scale what the tank makes (SM6 phase 3)
    const eff = outputFactor(ship.conditionOf(m.anchor)) * ship.cultureOf(m.anchor);
    const full = (ALGAE_RATE_PER_DAY * dt) / DAY_SECONDS;
    const want = full * eff * Math.min(1, co2 / ALGAE_CO2_TARGET_MIN);
    const take = Math.min(want, sim.co2[room.anchor] ?? 0);
    sim.co2[room.anchor] = (sim.co2[room.anchor] ?? 0) - take;
    sim.o2[room.anchor] = (sim.o2[room.anchor] ?? 0) + take;
    algae.set(m.anchor, full > 0 ? take / full : 0);
  }

  // ---------- System Terminals: seal breached rooms against injection; warn when missing or offline ----------
  const notes: string[] = [];
  const exposure = exposureOf(ship, breaches);
  // An open, working emergency vent counts as one open outer edge of its room (SM6 phase 10)
  for (const v of ship.ventOpen) {
    if (ship.machines.get(v) !== 'notventil' || !powered.has(v) || ship.conditionOf(v) <= 0) continue;
    const vroom = ship.roomAt(v);
    if (!vroom) continue;
    const ex = exposure.get(vroom.anchor) ?? { breaches: 0, open: 0 };
    ex.open += 1;
    exposure.set(vroom.anchor, ex);
  }
  const breached = new Set(exposure.keys());
  // Burning rooms are sealed against O2 injection too, like breached rooms (SM6 phase 10)
  const breachedO2 = new Set(breached);
  for (const k of Object.keys(sim.fire ?? {})) {
    const fr = ship.roomAt(k);
    if (fr) breachedO2.add(fr.anchor);
  }
  const working = new Map<Gas, Set<number>>();
  for (const gas of ['o2', 'co2'] as Gas[]) {
    const t = terminalsOn(machines, nets[gas], powered);
    working.set(gas, t.working);
    const hasInjector = machines.some((m) => m.type === (gas === 'o2' ? O2_INJECT : CO2_INJECT) && nets[gas].has(m.anchor));
    if (hasInjector && t.list.length === 0) notes.push(`No System Terminal on the ${gas === 'o2' ? 'O2' : 'CO2'} pipes: breaches are not sealed.`);
  }
  if (breaches.length) {
    for (const m of machines) {
      if (m.type === TERMINAL && !(powered.has(m.anchor) && m.state === 'aktiv')) setIssue(m, 'fail', 'offline: breach isolation disabled.');
    }
    if (working.get('o2')!.size === 0 && working.get('co2')!.size === 0) notes.push('System Terminal offline: breach isolation disabled.');
  }

  // ---------- Vents and tanks, network by network ----------
  for (const gas of ['o2', 'co2'] as Gas[]) {
    moveOnNetwork(ship, sim, machines, nets[gas], gas, powered, setIssue, gas === 'o2' ? breachedO2 : breached, working.get(gas)!);
  }

  const rooms = roomsByAnchor(ship);

  // ---------- Exposed rooms leak both gases: each breach and each leak point takes its share per sim second ----------
  for (const [anchor, ex] of exposure) {
    const keep = (1 - LEAK_POINT_LOSS / 100) ** ex.open;
    const loss = Math.min(MAX_LOSS, 100 * (1 - keep)); // % per sim second
    const f = (1 - loss / 100) ** dt;
    sim.o2[anchor] = (sim.o2[anchor] ?? 0) * f;
    sim.co2[anchor] = (sim.co2[anchor] ?? 0) * f;
  }

  // ---------- Open doors exchange gas between the two rooms ----------
  const closed = closedDoorSet(doorRooms, sim, ship);
  const flow = new Map<string, { o2: number; co2: number }>();
  const add = (k: string, gas: Gas, v: number): void => {
    const f = flow.get(k) ?? { o2: 0, co2: 0 };
    f[gas] += v;
    flow.set(k, f);
  };
  for (const [edge, a, b] of doorRooms) {
    if (closed.has(edge)) continue;
    const ra = rooms.get(a), rb = rooms.get(b);
    if (!ra || !rb) continue;
    const sa = ra.cells.length, sb = rb.cells.length;
    const conduct = (DOOR_FLOW_K * dt * sa * sb) / (sa + sb);
    for (const gas of ['o2', 'co2'] as Gas[]) {
      const d = (levelOf(sim, gas, a, sa) - levelOf(sim, gas, b, sb)) * conduct;
      add(a, gas, -d);
      add(b, gas, d);
    }
  }
  for (const [k, f] of flow) {
    sim.o2[k] = Math.max(0, (sim.o2[k] ?? 0) + f.o2);
    sim.co2[k] = Math.max(0, (sim.co2[k] ?? 0) + f.co2);
  }

  const vacuum: string[] = [];
  for (const room of rooms.values()) {
    const total = ((sim.o2[room.anchor] ?? 0) + (sim.co2[room.anchor] ?? 0)) / room.cells.length;
    if (total < VACUUM_KPA) vacuum.push(room.anchor);
  }

  let totalO2 = 0, totalCo2 = 0, tri = 0;
  for (const room of rooms.values()) {
    totalO2 += sim.o2[room.anchor] ?? 0;
    totalCo2 += sim.co2[room.anchor] ?? 0;
    tri += room.cells.length;
  }
  return {
    closedDoors: closed.size,
    closedEdges: [...closed],
    exposed: [...exposure.keys()],
    vacuum,
    algae,
    avgO2: tri ? totalO2 / tri : 0,
    avgCO2: tri ? totalCo2 / tri : 0,
    notes,
  };
}

/**
 * Vents and tanks of one gas on its pipe network. Injectors fill their room from the tanks, extractors
 * empty their room into the tanks. Rooms share one demand per gas, and the tanks give or take what they can.
 */
function moveOnNetwork(
  ship: Ship, sim: AirState, machines: MachineInst[], net: Map<string, number>, gas: Gas,
  powered: Set<string>, setIssue: AirSetIssue, breached: Set<string>, working: Set<number>,
): void {
  const pumpNets = new Set<number>();
  for (const m of machines) {
    if (m.type === PUMP && powered.has(m.anchor) && m.state === 'aktiv') {
      const g = net.get(m.anchor);
      if (g !== undefined) pumpNets.add(g);
    }
  }
  // Tanks of this gas, grouped by network
  const tankList = machines.filter((m) => gasOfTank(m.type) === gas && net.has(m.anchor));
  const stored = new Map<number, number>();
  const capacity = new Map<number, number>();
  for (const t of tankList) {
    const g = net.get(t.anchor)!;
    stored.set(g, (stored.get(g) ?? 0) + (sim.tanks[t.anchor] ?? 0));
    capacity.set(g, (capacity.get(g) ?? 0) + TANK_CAPACITY);
  }

  // Vents of this gas: hysteresis, then the room demand (injectors) or surplus (extractors)
  const injectType = gas === 'o2' ? O2_INJECT : CO2_INJECT;
  const extractType = gas === 'o2' ? O2_EXTRACT : CO2_EXTRACT;
  const injectRooms = new Map<string, { anchor: string; need: number; vents: MachineInst[]; g: number }>();
  const extractRooms = new Map<string, { anchor: string; surplus: number; vents: MachineInst[]; g: number }>();
  for (const m of machines) {
    if (m.type !== injectType && m.type !== extractType) continue;
    const g = net.get(m.anchor);
    if (g === undefined) continue;
    if (!powered.has(m.anchor) || m.state !== 'aktiv') { sim.ventOn[m.anchor] = false; continue; }
    if (!pumpNets.has(g)) {
      sim.ventOn[m.anchor] = false;
      setIssue(m, 'fail', 'not connected to a powered air pump on its pipes.');
      continue;
    }
    const room = ship.roomAt(m.anchor);
    if (!room) continue;
    const size = room.cells.length;
    const level = levelOf(sim, gas, room.anchor, size);
    const on = sim.ventOn[m.anchor] ?? false;
    const isInject = m.type === injectType;
    // A working System Terminal seals a breached room against injection; the gas stays in the tanks
    if (isInject && breached.has(room.anchor) && working.has(g)) {
      sim.ventOn[m.anchor] = false;
      setIssue(m, 'warn', 'Room sealed by System Terminal (hull breach or fire).');
      continue;
    }
    let next = on;
    if (isInject) {
      if (!on && level < ON_BELOW[gas]) next = true;
      else if (on && level >= fillTo(m.type, gas)) next = false;
    } else if (!on && level > ON_ABOVE[gas]) next = true;
    else if (on && level <= STANDARD[gas]) next = false;
    sim.ventOn[m.anchor] = next;
    if (!next) continue;
    if (isInject) {
      const entry = injectRooms.get(room.anchor) ?? { anchor: room.anchor, need: 0, vents: [], g };
      entry.need = Math.max(entry.need, (fillTo(m.type, gas) - level) * size);
      entry.vents.push(m);
      injectRooms.set(room.anchor, entry);
    } else {
      const entry = extractRooms.get(room.anchor) ?? { anchor: room.anchor, surplus: 0, vents: [], g };
      entry.surplus = Math.max(entry.surplus, (level - STANDARD[gas]) * size);
      entry.vents.push(m);
      extractRooms.set(room.anchor, entry);
    }
  }

  // Injection: limited by the stored gas of each network
  const groupsInject = new Map<number, { rooms: { anchor: string; need: number; vents: MachineInst[] }[]; total: number }>();
  for (const r of injectRooms.values()) {
    const e = groupsInject.get(r.g) ?? { rooms: [], total: 0 };
    e.rooms.push(r);
    e.total += r.need;
    groupsInject.set(r.g, e);
  }
  for (const [g, e] of groupsInject) {
    const have = stored.get(g) ?? 0;
    for (const v of e.rooms.flatMap((r) => r.vents)) {
      if (gas === 'o2' && have <= 0) setIssue(v, 'fail', 'No O2 in storage: nothing to inject.');
      else if (have <= 0) setIssue(v, 'warn', 'No CO2 in storage: nothing to inject.');
    }
    if (have <= 0 || e.total <= 0) continue;
    const factor = Math.min(1, have / e.total);
    let drawn = 0;
    for (const r of e.rooms) {
      const amount = r.need * factor;
      sim[gas][r.anchor] = (sim[gas][r.anchor] ?? 0) + amount;
      drawn += amount;
    }
    drainTanks(sim, tankList.filter((t) => net.get(t.anchor) === g), drawn);
  }

  // Extraction: limited by the free space in the tanks of each network
  const groupsExtract = new Map<number, { rooms: { anchor: string; surplus: number; vents: MachineInst[] }[]; total: number }>();
  for (const r of extractRooms.values()) {
    const e = groupsExtract.get(r.g) ?? { rooms: [], total: 0 };
    e.rooms.push(r);
    e.total += r.surplus;
    groupsExtract.set(r.g, e);
  }
  for (const [g, e] of groupsExtract) {
    const free = (capacity.get(g) ?? 0) - (stored.get(g) ?? 0);
    if (free <= 0) {
      for (const v of e.rooms.flatMap((r) => r.vents)) setIssue(v, 'warn', `the ${gas === 'o2' ? 'O2' : 'CO2'} tanks are full: extraction paused.`);
      continue;
    }
    if (e.total <= 0) continue;
    const factor = Math.min(1, free / e.total);
    let moved = 0;
    for (const r of e.rooms) {
      const amount = Math.min(r.surplus * factor, sim[gas][r.anchor] ?? 0);
      sim[gas][r.anchor] = (sim[gas][r.anchor] ?? 0) - amount;
      moved += amount;
    }
    fillTanks(sim, tankList.filter((t) => net.get(t.anchor) === g), moved);
  }
}

/** Takes `amount` out of the tanks, each in proportion to what it holds. */
export function drainTanks(sim: AirState, tanks: MachineInst[], amount: number): void {
  const total = tanks.reduce((s, t) => s + (sim.tanks[t.anchor] ?? 0), 0);
  if (total <= 0 || amount <= 0) return;
  for (const t of tanks) {
    const share = (sim.tanks[t.anchor] ?? 0) / total;
    sim.tanks[t.anchor] = Math.max(0, (sim.tanks[t.anchor] ?? 0) - amount * share);
  }
}

/** Puts `amount` into the tanks, each in proportion to the free space it has. */
function fillTanks(sim: AirState, tanks: MachineInst[], amount: number): void {
  const free = tanks.reduce((s, t) => s + (TANK_CAPACITY - (sim.tanks[t.anchor] ?? 0)), 0);
  if (free <= 0 || amount <= 0) return;
  for (const t of tanks) {
    const room = TANK_CAPACITY - (sim.tanks[t.anchor] ?? 0);
    sim.tanks[t.anchor] = Math.min(TANK_CAPACITY, (sim.tanks[t.anchor] ?? 0) + (amount * room) / free);
  }
}
