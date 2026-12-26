// Airlocks (SM6 phase 7). A room with exactly two airlock doors and a pressure pump is an airlock.
// Its two doors are never open at the same time. A cycle brings the room to the pressure of the side that is asked
// for: air is pumped out into the tanks (what does not fit is lost to space), or pumped in from the tanks. Then the
// door opens and holds, and closes again. A door on the hull opens to space, and the corpses in the room go out.
// Gas is kept in the tanks of its kind, not in the pipes of each network (a simplification of the SM6 spec).
// Numbers are placeholders.

import {
  AIRLOCK_CLOSE_S, AIRLOCK_EQUAL_KPA, AIRLOCK_OPEN_HOLD_S, AIRLOCK_OPEN_MAX_S, AIRLOCK_PUMP_PER_S,
  AIRLOCK_PUMP_TIMEOUT_S, AIRLOCK_SPACE_KPA, TANK_CAPACITY,
} from './constants';
import { levelOf, type AirState, type Gas } from './air';
import { cellKey, edgeCells, neighbor } from './grid';
import { writeLog } from './log';
import type { Room, Ship } from './ship';
import type { SimState } from './world';

export type Side = 'A' | 'B';

export interface AirlockState {
  phase: 'idle' | 'pumping' | 'open' | 'closing';
  /** The door being opened, open or closed */
  side: Side | null;
  /** Seconds in this phase */
  timer: number;
  /** Open: seconds until the door closes (reset while someone stands in the door) */
  holdLeft: number;
  /** Sides waiting to be opened, first come first served */
  requests: Side[];
  /** Hold sealed: no request is served while on */
  held: boolean;
}

export interface AirlockRoom {
  room: Room;
  /** The two airlock doors, smaller edge key first: side A is behind the first */
  doors: [string, string];
  /** Pressure pumps in the room */
  pumps: string[];
}

export function freshAirlock(): AirlockState {
  return { phase: 'idle', side: null, timer: 0, holdLeft: 0, requests: [], held: false };
}

/** The airlock rooms of the ship: two airlock doors and at least one pressure pump. */
export function airlockRooms(ship: Ship): AirlockRoom[] {
  // Each airlock door belongs to the room of its floor triangle (an outer door has only one side)
  const byRoom = new Map<string, { room: Room; doors: string[] }>();
  for (const e of ship.outlines().airlockDoors) {
    for (const t of edgeCells(e)) {
      const room = ship.roomAt(cellKey(...t));
      if (!room) continue;
      const g = byRoom.get(room.anchor) ?? { room, doors: [] };
      if (!g.doors.includes(e)) g.doors.push(e);
      byRoom.set(room.anchor, g);
    }
  }
  const out: AirlockRoom[] = [];
  for (const { room, doors } of byRoom.values()) {
    if (doors.length !== 2) continue;
    const pumps = room.machines.filter((a) => ship.machines.get(a) === 'schleuse');
    if (pumps.length === 0) continue;
    const sorted = [...doors].sort();
    out.push({ room, doors: [sorted[0], sorted[1]], pumps });
  }
  return out;
}

/**
 * The room on the far side of a door, or null when the door opens to space (it is on the hull).
 * A door edge may face a door group: then the far side is found by walking through the door squares along
 * their line (as the room pairing does), so the room beyond the door group is the one returned.
 */
export function beyond(ship: Ship, room: Room, edge: string): Room | null {
  const [a, b] = edgeCells(edge);
  const outside = room.cells.includes(cellKey(...a)) ? b : a;
  const ko = cellKey(...outside);
  if (!ship.floor.has(ko) || room.cells.includes(ko)) return null;
  const [oi, oj, dOut] = outside;
  if (!ship.doorGroups.has(`${oi},${oj}`)) return ship.roomAt(ko) ?? null;
  // Through the door group: step away from the room, square by square, while the squares are door squares
  const away = (dOut + 2) % 4;
  let cur: [number, number] = [oi, oj];
  for (;;) {
    const [ni, nj, dn] = neighbor(cur[0], cur[1], away, 2);
    if (ship.doorGroups.has(`${ni},${nj}`)) { cur = [ni, nj]; continue; }
    const far = cellKey(ni, nj, dn);
    return ship.floor.has(far) ? ship.roomAt(far) ?? null : null;
  }
}

/** The airlock room that a pressure pump would jettison into: one with a door to space. Null if none. */
export function spacePump(ship: Ship): string | null {
  for (const ar of airlockRooms(ship)) {
    if (beyond(ship, ar.room, ar.doors[0]) === null || beyond(ship, ar.room, ar.doors[1]) === null) return ar.pumps[0];
  }
  return null;
}

export function sideEdge(ar: AirlockRoom, side: Side): string {
  return side === 'A' ? ar.doors[0] : ar.doors[1];
}

/** Total pressure (O2 + CO2, kPa) of a room. */
function pressure(sim: AirState, room: Room): number {
  return levelOf(sim, 'o2', room.anchor, room.cells.length) + levelOf(sim, 'co2', room.anchor, room.cells.length);
}

/** The pressure the airlock must reach before the door to `side` opens: the far room's, or 0 for space. */
export function targetKpa(ship: Ship, sim: AirState, ar: AirlockRoom, side: Side): number {
  const far = beyond(ship, ar.room, sideEdge(ar, side));
  return far ? pressure(sim, far) : 0;
}

/** Puts gas into the tanks that hold that gas. Returns the amount that fitted. */
function storeGas(sim: AirState, gas: Gas, amount: number): number {
  const tanks = Object.keys(sim.tanks).filter((a) => sim.tankGas?.[a] === gas);
  const free = tanks.reduce((s, a) => s + Math.max(0, TANK_CAPACITY - sim.tanks[a]), 0);
  if (free <= 0 || amount <= 0) return 0;
  const put = Math.min(amount, free);
  for (const a of tanks) sim.tanks[a] += put * (Math.max(0, TANK_CAPACITY - sim.tanks[a]) / free);
  return put;
}

/** Takes gas out of the tanks that hold it. Returns the amount taken. */
function takeGas(sim: AirState, gas: Gas, amount: number): number {
  const tanks = Object.keys(sim.tanks).filter((a) => sim.tankGas?.[a] === gas);
  const have = tanks.reduce((s, a) => s + sim.tanks[a], 0);
  if (have <= 0 || amount <= 0) return 0;
  const take = Math.min(amount, have);
  for (const a of tanks) sim.tanks[a] -= take * (sim.tanks[a] / have);
  return take;
}

/** Moves up to `rate` gas units toward `target` pressure: out into the tanks, or in from them. */
function cyclePump(sim: AirState, room: Room, target: number, rate: number): void {
  const n = room.cells.length;
  const level = pressure(sim, room);
  const o2 = sim.o2[room.anchor] ?? 0;
  const co2 = sim.co2[room.anchor] ?? 0;
  const total = o2 + co2;
  if (level > target) {
    const amount = Math.min(rate, (level - target) * n, total);
    if (amount <= 0) return;
    const outO2 = amount * (o2 / total), outCo2 = amount * (co2 / total);
    sim.o2[room.anchor] = o2 - outO2;
    sim.co2[room.anchor] = co2 - outCo2;
    // Whatever the tanks cannot take is vented to space
    storeGas(sim, 'o2', outO2);
    storeGas(sim, 'co2', outCo2);
  } else if (level < target) {
    const need = Math.min(rate, (target - level) * n);
    const ratio = total > 0 ? o2 / total : 1;
    const gotO2 = takeGas(sim, 'o2', need * ratio);
    const gotCo2 = takeGas(sim, 'co2', need * (1 - ratio));
    sim.o2[room.anchor] = o2 + gotO2;
    sim.co2[room.anchor] = co2 + gotCo2;
  }
}

/** The crew stands in or next to the door: it stays open. */
function occupied(sim: SimState, edge: string): boolean {
  const cells = new Set(edgeCells(edge).map((t) => cellKey(...t)));
  return sim.crew.some((c) => c.state !== 'dead' && cells.has(c.cell));
}

/** Records a request for the airlock door a crew member is waiting at. */
/** Door edges of the airlocks held sealed (SM6 phase 7): no path may cross them. */
export function heldAirlockDoors(ship: Ship, sim: { airlocks?: Record<string, AirlockState> }): Set<string> {
  const out = new Set<string>();
  for (const ar of airlockRooms(ship)) {
    if (sim.airlocks?.[ar.room.anchor]?.held) { out.add(ar.doors[0]); out.add(ar.doors[1]); }
  }
  return out;
}

export function requestAirlock(ship: Ship, sim: { airlocks?: Record<string, AirlockState> }, edge: string): void {
  for (const ar of airlockRooms(ship)) {
    const i = ar.doors.indexOf(edge);
    if (i < 0) continue;
    const all = (sim.airlocks ??= {});
    const st = (all[ar.room.anchor] ??= freshAirlock());
    const side: Side = i === 0 ? 'A' : 'B';
    if (!st.requests.includes(side)) st.requests.push(side);
    return;
  }
}

/** Captain's command: cycle the airlock to a side (the same as a crew member waiting there). */
export function cycleTo(ship: Ship, sim: SimState, anchor: string, side: Side): void {
  const ar = airlockRooms(ship).find((x) => x.room.anchor === anchor);
  if (!ar) return;
  const st = (sim.airlocks[anchor] ??= freshAirlock());
  if (!st.requests.includes(side)) st.requests.push(side);
}

/** Captain's command: hold the airlock sealed (no request is served) or release it. */
export function setAirlockHold(sim: SimState, anchor: string, on: boolean): void {
  const st = (sim.airlocks[anchor] ??= freshAirlock());
  st.held = on;
}

/**
 * One step of every airlock cycle. Runs before the doors are decided for the air and the crew.
 * Fills sim.airlockOpen with the door edges that are open now.
 */
export function airlockStep(ship: Ship, sim: SimState, dt: number): void {
  sim.airlockOpen.clear();
  const rooms = airlockRooms(ship);
  const keep = new Set<string>();
  for (const ar of rooms) {
    const key = ar.room.anchor;
    keep.add(key);
    const st = (sim.airlocks[key] ??= freshAirlock());
    const pumpsOn = ar.pumps.filter((p) => sim.powered.has(p)).length;
    const cells = new Set(ar.room.cells);
    const crewInside = sim.crew.some((c) => c.state !== 'dead' && cells.has(c.cell));

    // A corpse in the room goes out through a door to space once no one is inside (SM6 phase 7 §4.4)
    if (st.phase === 'idle' && !crewInside && sim.corpses.some((k) => cells.has(k.cell))) {
      const space: Side | null = beyond(ship, ar.room, ar.doors[0]) === null ? 'A'
        : beyond(ship, ar.room, ar.doors[1]) === null ? 'B' : null;
      if (space && !st.requests.includes(space)) st.requests.push(space);
    }

    // Idle: start the next request, if there is power and nothing holds the airlock
    if (st.phase === 'idle' && st.requests.length && !st.held && pumpsOn > 0) {
      st.side = st.requests.shift()!;
      st.phase = 'pumping';
      st.timer = 0;
    }

    if (st.phase === 'pumping' && st.side) {
      const target = targetKpa(ship, sim, ar, st.side);
      const level = pressure(sim, ar.room);
      const tol = target === 0 ? AIRLOCK_SPACE_KPA : AIRLOCK_EQUAL_KPA;
      if (Math.abs(level - target) <= tol) {
        st.phase = 'open';
        st.timer = 0;
        st.holdLeft = AIRLOCK_OPEN_HOLD_S;
      } else if (pumpsOn > 0) {
        cyclePump(sim, ar.room, target, AIRLOCK_PUMP_PER_S * pumpsOn * dt);
        st.timer += dt;
        if (st.timer > AIRLOCK_PUMP_TIMEOUT_S && level < target) {
          // The tanks are empty: the door opens anyway and the doors equalise
          writeLog(sim, {
            cat: 'system', sev: 'warn', title: 'Airlock forced',
            text: 'The airlock opened without full pressure: the tanks are empty.',
          });
          st.phase = 'open';
          st.timer = 0;
          st.holdLeft = AIRLOCK_OPEN_HOLD_S;
        }
      }
    }

    if (st.phase === 'open' && st.side) {
      const edge = sideEdge(ar, st.side);
      sim.airlockOpen.add(edge);
      st.timer += dt;
      const toSpace = targetKpa(ship, sim, ar, st.side) === 0 && beyond(ship, ar.room, edge) === null;
      if (toSpace) {
        // The hull door is open: the room is open to space through it (the leak of SM6 phase 2)
        // Removed in place: the corpse list is shared with the saved roster
        for (let i = sim.corpses.length - 1; i >= 0; i--) {
          const k = sim.corpses[i];
          if (!cells.has(k.cell)) continue;
          sim.corpses.splice(i, 1);
          sim.stats.jettisoned += 1;
          writeLog(sim, { cat: 'crew', sev: 'info', title: 'Jettisoned', cell: k.cell, crew: k.id, text: k.name + "'s body was jettisoned through the airlock." });
        }
      }
      if (occupied(sim, edge)) st.holdLeft = AIRLOCK_OPEN_HOLD_S;
      else st.holdLeft -= dt;
      if (!occupied(sim, edge) && (st.holdLeft <= 0 || st.timer >= AIRLOCK_OPEN_MAX_S)) {
        st.phase = 'closing';
        st.timer = 0;
      }
    }

    if (st.phase === 'closing' && st.side) {
      st.timer += dt;
      if (st.timer >= AIRLOCK_CLOSE_S) {
        st.phase = 'idle';
        st.side = null;
        st.timer = 0;
      }
    }

    // Safety check: never two doors of one airlock open at once. Close both if it ever happens.
    if (ar.doors.filter((e) => sim.airlockOpen.has(e)).length > 1) {
      for (const e of ar.doors) sim.airlockOpen.delete(e);
      st.phase = 'idle';
      st.side = null;
      writeLog(sim, { cat: 'system', sev: 'danger', title: 'Airlock error', text: 'Both airlock doors were open: both are closed.' });
    }
  }
  for (const k of Object.keys(sim.airlocks)) if (!keep.has(k)) delete sim.airlocks[k];
}
