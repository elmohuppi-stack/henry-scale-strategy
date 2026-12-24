// Why something does not work (SM6 spec p01 §4.3), and which rooms show a warning icon (§4.4).
import type { Ship } from './ship';
import { MACHINES } from './machines';
import { breachedRooms, levelOf } from './air';
import { BROKEN_AT, CO2_SUFFOCATE, O2_SAFE_MAX, O2_SUFFOCATE, TANK_CAPACITY } from './constants';
import type { Report, SimState } from './world';
import { machineCells } from './machines';
import { EDGE_INDICES, edgeKey, parseCell } from './grid';

/** The edge keys around a triangle. */
function cellEdgeKeys(cell: string): string[] {
  const [i, j, d] = parseCell(cell);
  return EDGE_INDICES.map((e) => edgeKey(i, j, d, e));
}

/** The reason a machine does not work, and up to two steps on from it: at most three lines. Every issue has at least two (SM6 phase 12). */
export function explain(ship: Ship, sim: SimState, rep: Report, anchor: string): string[] {
  const lines: string[] = [];
  const issue = rep.issues.get(anchor);
  if (issue) lines.push(issue.text);
  const type = ship.machines.get(anchor);
  if (!type) return lines;
  const text = issue?.text ?? '';
  const cond = Math.round(ship.conditionOf(anchor) * 100);
  const room = ship.roomAt(anchor);
  const roomCells = room?.cells ?? [];

  if (type === 'algentank' && text.includes('missing water')) {
    lines.push(`Drinking water is ${Math.round(sim.water)} L.`);
    const running = ship.machineList().some((m) => m.type === 'schmelzer' && m.state === 'aktiv' && rep.powered.has(m.anchor));
    if (!running) lines.push('No ice melter is running.');
    else if (sim.ice <= 0) lines.push('The hangar has no ice: grab an ice chunk.');
  } else if ((type === 'o2auslass' || type === 'o2ansaug') && text.includes('No O2 in storage')) {
    const tanks = Object.entries(sim.tanks).filter(([a]) => sim.tankGas[a] === 'o2');
    const stored = tanks.reduce((s, [, v]) => s + v, 0);
    lines.push(`O2 tanks: ${Math.round(stored)} of ${tanks.length * TANK_CAPACITY}.`);
  } else if ((type === 'co2einlass' || type === 'co2ansaug') && text.includes('No CO2 in storage')) {
    const tanks = Object.entries(sim.tanks).filter(([a]) => sim.tankGas[a] === 'co2');
    const stored = tanks.reduce((s, [, v]) => s + v, 0);
    lines.push(`CO₂ tanks: ${Math.round(stored)} of ${tanks.length * TANK_CAPACITY}.`);
  } else if (text.includes('tanks are full')) {
    lines.push('The tanks take no more of this gas: they are at capacity.');
    lines.push('Extraction starts again when a tank has room.');
  } else if (text.includes('missing CO2')) {
    const co2 = levelOf(sim, 'co2', room?.anchor ?? anchor, roomCells.length || 1);
    lines.push(`CO₂ in the room: ${co2.toFixed(2)} kPa. The algae take it from the room.`);
    const inlet = room ? room.machines.find((a) => ship.machines.get(a) === 'co2einlass') : undefined;
    lines.push(inlet ? `The CO₂ inlet in this room is ${rep.powered.has(inlet) ? 'running' : 'off or unpowered'}.` : 'This room has no CO₂ inlet.');
  } else if (text.includes('no biomass')) {
    lines.push(`Biomass ${sim.biomass.toFixed(1)}. The hydroponic beds feed on it.`);
    const tanks = ship.machineList().filter((m) => m.type === 'algentank' && m.state === 'aktiv' && rep.powered.has(m.anchor)).length;
    lines.push(`Algae tanks running: ${tanks}.`);
  } else if (text.includes('no ice in the hangar')) {
    lines.push(`Hangar ice: ${Math.round(sim.ice)} L. Ice chunks in reach: ${sim.chunks.length}.`);
  } else if (text.includes('offline: breach isolation')) {
    lines.push('Breaches drain the tanks while it is offline.');
    lines.push(`Condition ${cond} %, ${rep.powered.has(anchor) ? 'powered' : 'no power'}.`);
  } else if (text.includes('Room sealed by System Terminal')) {
    const open = sim.breaches.some((e) => roomCells.some((k) => breachTouches(k, e)));
    const burning = roomCells.some((k) => (sim.fire?.[k] ?? 0) > 0);
    lines.push(`The room is ${open ? 'open to space' : burning ? 'burning' : 'sealed by the terminal'}.`);
    lines.push('Seal the breach or put out the fire; the terminal then allows O₂ again.');
  } else if (text.includes('no cooling loop')) {
    lines.push('A reactor needs a cooling loop in the same room.');
    const loops = room ? room.machines.filter((a) => ship.machines.get(a) === 'kuehler').length : 0;
    lines.push(`Cooling loops in this room: ${loops}.`);
  } else if (text.startsWith('broken:')) {
    lines.push(`Condition ${cond} %.`);
    const cells = machineCells(type, anchor);
    const job = sim.jobs.find((j) => j.kind === 'repair' && cells.includes(j.cell));
    if (!job) lines.push('Repair job: none yet. A repair can be ordered with the repair tool.');
    else if (job.assignee === null) lines.push('Repair job: waiting for a free crew member.');
    else {
      const who = sim.crew.find((c) => c.id === job.assignee);
      lines.push(`Repair job: ${who ? who.name : 'a crew member'} is on it.`);
    }
  } else if (rep.unpowered.has(anchor)) {
    if (rep.supplyMW < rep.demandMW) lines.push(`Power: supply ${rep.supplyMW.toFixed(0)} MW, demand ${rep.demandMW.toFixed(0)} MW.`);
    else lines.push('Not connected to a power source: check the cables.');
    if (ship.brokenCables.size) lines.push(`${ship.brokenCables.size} cable(s) cut.`);
  } else if (text.includes('air pump')) {
    const pumps = [...ship.machines].filter(([, t]) => t === 'luftpumpe').map(([a]) => a);
    const failing = pumps.map((a) => rep.issues.get(a)?.text).find((t) => t !== undefined);
    lines.push(failing ?? (pumps.length ? 'No air pump is running on its pipes: check its power.' : 'No air pump is built.'));
  }
  // Fallback: at least two lines for every issue
  if (lines.length < 2) lines.push(`Condition ${cond} %, ${rep.powered.has(anchor) ? 'on the grid' : 'off the grid'}.`);
  return lines.slice(0, 3);
}

/** Whether a breach edge lies on a triangle's edge (its room is open to space there). */
function breachTouches(cell: string, edge: string): boolean {
  return cellEdgeKeys(cell).includes(edge);
}

/** Warning flags per room (keyed by the room's anchor): a breach, no power, or bad air (SM6 spec p01 §4.4). */
export type RoomFlag = 'breach' | 'noPower' | 'badAir' | 'vacuum' | 'open' | 'broken' | 'fire';

export function roomFlags(ship: Ship, sim: SimState, rep: Report): Map<string, Set<RoomFlag>> {
  const out = new Map<string, Set<RoomFlag>>();
  const flag = (anchor: string, f: RoomFlag) => {
    const s = out.get(anchor) ?? new Set<RoomFlag>();
    s.add(f);
    out.set(anchor, s);
  };
  for (const a of breachedRooms(ship, sim.breaches)) flag(a, 'breach');
  // Vacuum, and exposed by open plating (no breach): the room has no hull where it is open (SM6 phase 2)
  const breachRooms = breachedRooms(ship, sim.breaches);
  for (const a of rep.vacuum) flag(a, 'vacuum');
  for (const a of rep.exposed) if (!breachRooms.has(a) && !rep.vacuum.includes(a)) flag(a, 'open');
  for (const room of ship.rooms()) {
    if (room.machines.some((a) => rep.unpowered.has(a))) flag(room.anchor, 'noPower');
    if (room.machines.some((a) => ship.conditionOf(a) <= BROKEN_AT)) flag(room.anchor, 'broken');
    if (room.cells.some((k) => (sim.fire?.[k] ?? 0) > 0)) flag(room.anchor, 'fire');
    const size = room.cells.length;
    const o2 = levelOf(sim, 'o2', room.anchor, size);
    const co2 = levelOf(sim, 'co2', room.anchor, size);
    if (o2 < O2_SUFFOCATE || co2 > CO2_SUFFOCATE || o2 > O2_SAFE_MAX) flag(room.anchor, 'badAir');
  }
  return out;
}

/** Name of the machine for a log title. */
export function machineTitle(ship: Ship, anchor: string): string {
  const type = ship.machines.get(anchor);
  return type ? MACHINES[type].name : anchor;
}
