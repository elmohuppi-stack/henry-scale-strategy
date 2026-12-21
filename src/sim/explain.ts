// Why something does not work (SM6 spec p01 §4.3), and which rooms show a warning icon (§4.4).
import type { Ship } from './ship';
import { MACHINES } from './machines';
import { breachedRooms, levelOf } from './air';
import { CO2_SUFFOCATE, O2_SAFE_MAX, O2_SUFFOCATE, TANK_CAPACITY } from './constants';
import type { Report, SimState } from './world';

/** The reason a machine does not work, and up to two steps on from it: at most three lines. */
export function explain(ship: Ship, sim: SimState, rep: Report, anchor: string): string[] {
  const lines: string[] = [];
  const issue = rep.issues.get(anchor);
  if (issue) lines.push(issue.text);
  const type = ship.machines.get(anchor);
  if (!type) return lines;

  if (type === 'algentank' && issue?.text.includes('missing water')) {
    lines.push(`Drinking water is ${Math.round(sim.water)} L.`);
    const running = ship.machineList().some((m) => m.type === 'schmelzer' && m.state === 'aktiv' && rep.powered.has(m.anchor));
    if (!running) lines.push('No ice melter is running.');
    else if (sim.ice <= 0) lines.push('The hangar has no ice: grab an ice chunk.');
  } else if ((type === 'o2auslass' || type === 'o2ansaug') && issue?.text.includes('No O2 in storage')) {
    const tanks = Object.entries(sim.tanks).filter(([a]) => sim.tankGas[a] === 'o2');
    const stored = tanks.reduce((s, [, v]) => s + v, 0);
    lines.push(`O2 tanks: ${Math.round(stored)} of ${tanks.length * TANK_CAPACITY}.`);
  } else if (rep.unpowered.has(anchor)) {
    if (rep.supplyMW < rep.demandMW) lines.push(`Power: supply ${rep.supplyMW.toFixed(0)} MW, demand ${rep.demandMW.toFixed(0)} MW.`);
    else lines.push('Not connected to a power source: check the cables.');
    if (ship.brokenCables.size) lines.push(`${ship.brokenCables.size} cable(s) cut.`);
  } else if (issue?.text.includes('air pump')) {
    const pumps = [...ship.machines].filter(([, t]) => t === 'luftpumpe').map(([a]) => a);
    const failing = pumps.map((a) => rep.issues.get(a)?.text).find((t) => t !== undefined);
    lines.push(failing ?? (pumps.length ? 'No air pump is running on its pipes: check its power.' : 'No air pump is built.'));
  }
  return lines.slice(0, 3);
}

/** Warning flags per room (keyed by the room's anchor): a breach, no power, or bad air (SM6 spec p01 §4.4). */
export type RoomFlag = 'breach' | 'noPower' | 'badAir' | 'vacuum' | 'open';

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
