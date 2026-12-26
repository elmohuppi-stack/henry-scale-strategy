// Fire (SM6 phase 10): burns per triangle, eats O2 and makes CO2, damages machines and burns crew.
// It spreads through open doors, is starved by sealing rooms or venting them, and crew put it out with extinguish
// jobs. Rules: docs/SM6/p10-fire.md. Numbers are the spec's first values.

import { DAY_SECONDS, FIRE_MIN_O2, O2_STANDARD, VACUUM_KPA } from './constants';
import { addJob, type Job } from './jobs';
import { levelOf } from './air';
import { MACHINES } from './machines';
import { writeLog, roomName } from './log';
import { OUTER_PARTS } from './body';
import { injureWorn } from './items';
import { cellKey, centroid, EDGE_INDICES, edgeKey, neighbor, parseCell, squareAnchor, squareNeighbors, touching, type Pt } from './grid';

/** Fire passes through a shared lattice point at this fraction of the edge chance (triangle-tiles §3.7) */
const POINT_SPREAD = 0.3;

/**
 * The room a burning triangle belongs to. A door square's triangles belong to no room, so such a triangle burns
 * as part of an adjacent room (triangle-tiles §3.5); otherwise its fire would be dropped at once.
 */
function fireRoom(ship: Ship, k: string): ReturnType<Ship['roomAt']> {
  const own = ship.roomAt(k);
  if (own) return own;
  for (const n of touching(k)) {
    if (!ship.floor.has(n) || ship.doorGroups.has(n.split(',').slice(0, 2).join(','))) continue;
    const r = ship.roomAt(n);
    if (r) return r;
  }
  return undefined;
}

/** A door square whose door is closed right now counts as wall for fire (triangle-tiles §3.5). */
function closedDoorTri(ship: Ship, closed: Set<string>, k: string): boolean {
  const [i, j] = parseCell(k);
  if (!ship.doorGroups.has(`${i},${j}`)) return false;
  return [0, 1, 2, 3].some((d) => closed.has(edgeKey(i, j, d, 2)));
}

/**
 * Fire on a square: the strongest of its four triangles. Fire spreads and is put out per triangle, but the crew
 * judge a place by its square, so a square counts as burning when any of its triangles does (overhaul step 5).
 */
export function squareFire(fire: Record<string, number> | undefined, cell: string): number {
  if (!fire) return 0;
  // Keys are "i,j,d": the square's four keys share everything before the last comma, so no parsing is needed
  const base = cell.slice(0, cell.lastIndexOf(',') + 1);
  let m = 0;
  for (let d = 0; d < 4; d++) m = Math.max(m, fire[base + d] ?? 0);
  return m;
}
import type { Ship } from './ship';
import type { SimState } from './world';

/** Intensity a new fire starts with */
export const FIRE_IGNITE_I = 0.3;
/** Intensity per sim s at standard O2 (scaled linearly to 0 at FIRE_MIN_O2) */
export const FIRE_GROWTH_PER_S = 0.06;
/** Intensity lost per sim s below FIRE_MIN_O2 */
export const FIRE_STARVE_PER_S = 0.2;
/** Chance per sim s, per neighbour, at intensity 1 */
export const FIRE_SPREAD_PER_S = 0.08;
/** Intensity of a triangle the fire spreads into */
export const FIRE_SPREAD_I = 0.15;
/** O2 per sim s per triangle at intensity 1, turned 1:1 into CO2 */
export const FIRE_O2_PER_S = 3;
/** Machine condition per sim s at intensity 1 */
export const FIRE_MACHINE_DMG_PER_S = 0.02;
/** Health per sim s at intensity 1, on one outer part */
export const FIRE_BURN_PER_S = 0.06;
/** Crew don't step onto triangles above this intensity */
export const FIRE_AVOID_I = 0.3;
/** Squares around a firefighter that they can put out */
export const EXTINGUISH_RADIUS = 1.5;
/** Intensity per sim s at skill level 0 (times the skill speed) */
export const EXTINGUISH_PER_S = 0.3;
/** Game days a scorch mark stays */
export const SCORCH_FADE_DAYS = 3;

/** The part of the simulation the fire helpers read (SM6 phase 10). */
export interface FireView { fire?: Record<string, number> }

/** Burning rooms (anchors) right now, from the fire on the triangles. */
export function burningRooms(ship: Ship, sim: FireView): Set<string> {
  const out = new Set<string>();
  for (const k of Object.keys(sim.fire ?? {})) {
    const room = ship.roomAt(k);
    if (room) out.add(room.anchor);
  }
  return out;
}

/** Triangles above the avoid level: crew paths keep off them (path.ts). */
export function avoidSet(sim: FireView): Set<string> {
  const out = new Set<string>();
  for (const [k, i] of Object.entries(sim.fire ?? {})) if (i > FIRE_AVOID_I) out.add(k);
  return out;
}

/** Ignites the triangles of a machine (its floor cells), or the given triangles. */
export function igniteCells(sim: SimState, cells: string[]): void {
  sim.fire ??= {};
  for (const k of cells) sim.fire[k] = Math.max(sim.fire[k] ?? 0, FIRE_IGNITE_I);
}

/** One fire step (after the air step). `closed` holds the doors that are closed right now. */
export function fireStep(ship: Ship, sim: SimState, dt: number, closed: Set<string>): void {
  sim.fire ??= {};
  sim.scorch ??= {};
  sim.burnAcc ??= {};
  const before = burningRooms(ship, sim);

  // Old scorch marks fade away
  for (const [k, t] of Object.entries(sim.scorch)) if (sim.time - t > SCORCH_FADE_DAYS * DAY_SECONDS) delete sim.scorch[k];

  // A sealed room whose anchor is no longer a room anchor loses its seal
  for (const anchor of [...ship.sealedRooms]) {
    if (!ship.rooms().some((r) => r.anchor === anchor)) {
      ship.sealedRooms.delete(anchor);
      writeLog(sim, { cat: 'system', sev: 'info', title: 'Door seal lifted', cell: anchor, text: 'Door seal lifted: the room changed.' });
    }
  }

  // A vented room (emergency vent working and open) puts its fire out at once
  for (const v of ship.ventOpen) {
    const room = ship.roomAt(v);
    if (!room || !isVentWorking(ship, sim, v)) continue;
    for (const k of room.cells) delete sim.fire[k];
  }

  const next: Record<string, number> = { ...sim.fire };
  const spread = new Map<string, number>();
  for (const k of Object.keys(sim.fire)) {
    if (!ship.floor.has(k)) { delete next[k]; continue; }
    let I = sim.fire[k];
    const room = fireRoom(ship, k);
    if (!room) { delete next[k]; continue; }
    const size = room.cells.length;
    const total = levelOf(sim, 'o2', room.anchor, size) + levelOf(sim, 'co2', room.anchor, size);
    const o2 = levelOf(sim, 'o2', room.anchor, size);
    if (total < VACUUM_KPA) I = 0;
    else if (o2 >= FIRE_MIN_O2) I = Math.min(1, I + (FIRE_GROWTH_PER_S * (o2 - FIRE_MIN_O2)) / (O2_STANDARD - FIRE_MIN_O2) * dt);
    else I -= FIRE_STARVE_PER_S * dt;
    if (I > 0) {
      // The fire eats O2 from its room and gives CO2 back
      const use = Math.min(FIRE_O2_PER_S * I * dt, sim.o2[room.anchor] ?? 0);
      sim.o2[room.anchor] = (sim.o2[room.anchor] ?? 0) - use;
      sim.co2[room.anchor] = (sim.co2[room.anchor] ?? 0) + use;
      // Spread to touching floor triangles (triangle-tiles §3.7): across an open edge at the full chance, through a
      // shared point only at POINT_SPREAD of it. Wall tiles and space never burn; closed doors stop it.
      const [i, j, d] = parseCell(k);
      const onEdge = new Set<string>();
      for (const e of EDGE_INDICES) {
        const nk = cellKey(...neighbor(i, j, d, e));
        onEdge.add(nk);
        if (!ship.floor.has(nk)) continue;
        const ed = edgeKey(i, j, d, e);
        if (ship.wallOnEdge(ed) || closed.has(ed)) continue;
        if (sim.rng() < FIRE_SPREAD_PER_S * I * dt) spread.set(nk, Math.max(spread.get(nk) ?? 0, FIRE_SPREAD_I));
      }
      for (const nk of touching(k)) {
        if (onEdge.has(nk) || !ship.floor.has(nk) || closedDoorTri(ship, closed, nk)) continue;
        if (sim.rng() < FIRE_SPREAD_PER_S * I * dt * POINT_SPREAD) spread.set(nk, Math.max(spread.get(nk) ?? 0, FIRE_SPREAD_I));
      }
    }
    if (I <= 0) {
      delete next[k];
      sim.scorch[k] = sim.time;
    } else {
      next[k] = Math.min(1, I);
    }
  }

  // Spreading fire: new triangles, and a log line when it reaches another room
  const burningNow = new Set(Object.keys(next).map((k) => ship.roomAt(k)?.anchor).filter((x): x is string => !!x));
  for (const [nk, v] of spread) {
    if (next[nk] !== undefined) { next[nk] = Math.max(next[nk], v); continue; }
    next[nk] = v;
    const room = ship.roomAt(nk);
    if (room && !before.has(room.anchor) && !burningNow.has(room.anchor)) {
      writeLog(sim, { cat: 'damage', sev: 'danger', title: 'Fire spreading', cell: nk, text: `The fire spread into the ${roomName(ship, nk)}.` });
    }
  }
  sim.fire = next;

  stepFireMachines(ship, sim, dt);
  stepFireCrew(sim, dt);

  // Rooms whose fire has gone out
  const after = burningRooms(ship, sim);
  for (const anchor of before) {
    if (after.has(anchor)) continue;
    writeLog(sim, { cat: 'system', sev: 'info', title: 'Fire out', cell: anchor, text: `The fire in the ${roomName(ship, anchor)} is out.` });
  }
  for (const k of Object.keys(sim.fire)) if (!ship.floor.has(k)) delete sim.fire[k];
  if (!Object.keys(sim.fire).length) sim.burnedNow = [];
}

/** Whether an emergency vent is open and can work: powered and not broken. */
export function isVentWorking(ship: Ship, sim: SimState, anchor: string): boolean {
  return ship.ventOpen.has(anchor) && (sim.powered?.has(anchor) ?? false) && ship.conditionOf(anchor) > 0;
}

/** Machines in fire lose condition; an O2 or CO2 tank that breaks (condition 0) releases its gas into its room. */
function stepFireMachines(ship: Ship, sim: SimState, dt: number): void {
  for (const m of ship.machineList()) {
    let imax = 0;
    for (const k of m.cells) imax = Math.max(imax, sim.fire[k] ?? 0);
    if (imax <= 0) continue;
    const before = ship.conditionOf(m.anchor);
    const after = Math.max(0, before - FIRE_MACHINE_DMG_PER_S * imax * dt);
    ship.setCondition(m.anchor, after);
    if (before > 0 && after <= 0 && (m.type === 'o2tank' || m.type === 'co2tank')) {
      const room = ship.roomAt(m.anchor);
      const gas = m.type === 'o2tank' ? 'o2' : 'co2';
      if (room) {
        sim[gas][room.anchor] = (sim[gas][room.anchor] ?? 0) + (sim.tanks[m.anchor] ?? 0);
      }
      sim.tanks[m.anchor] = 0;
      writeLog(sim, { cat: 'damage', sev: 'danger', title: 'Tank burst', cell: m.anchor, text: `An ${MACHINES[m.type].name} burst in the fire in the ${roomName(ship, m.anchor)}.` });
    }
  }
}

/** Crew on a burning triangle are burned: one outer part per sim second, scaled by the fire's intensity. */
function stepFireCrew(sim: SimState, dt: number): void {
  for (const c of sim.crew) {
    if (c.state === 'dead') continue;
    const I = squareFire(sim.fire, c.cell);
    if (I <= 0) continue;
    const acc = (sim.burnAcc![c.id] ?? 0) + dt;
    if (acc < 1) { sim.burnAcc![c.id] = acc; continue; }
    sim.burnAcc![c.id] = acc - 1;
    const ids = OUTER_PARTS.filter((id) => !c.body[id].missing);
    if (!ids.length) continue;
    const part = ids[Math.floor(sim.rng() * ids.length)];
    injureWorn(sim, c, part, FIRE_BURN_PER_S * I, 'burn');
    const burned = (sim.burnedNow ??= []);
    if (!burned.includes(c.id)) {
      burned.push(c.id);
      writeLog(sim, { cat: 'crew', sev: 'warn', title: `${c.name} burned`, cell: c.cell, crew: c.id, text: `${c.name} was burned (${part.replace('_', ' ')}).` });
    }
  }
}

/** Keeps the extinguish jobs of each burning room at min(3, ceil(burning triangles / 6)). Drops them when the room is out. */
export function fireJobs(ship: Ship, sim: SimState, jobs: Job[]): void {
  const counts = new Map<string, number>();
  for (const k of Object.keys(sim.fire ?? {})) {
    const room = ship.roomAt(k);
    if (room) counts.set(room.anchor, (counts.get(room.anchor) ?? 0) + 1);
  }
  for (let i = jobs.length - 1; i >= 0; i--) {
    const j = jobs[i];
    if (j.kind === 'extinguish' && !counts.has(j.cell)) jobs.splice(i, 1);
  }
  for (const [anchor, n] of counts) {
    const want = Math.min(3, Math.ceil(n / 6));
    const have = jobs.filter((j) => j.kind === 'extinguish' && j.cell === anchor).length;
    for (let i = have; i < want; i++) addJob(jobs, { kind: 'extinguish', cell: anchor, to: null });
  }
}

/** The burning triangles of one room that a firefighter at the given triangle can reach within EXTINGUISH_RADIUS. */
export function burningNear(sim: FireView, k: string, room: string, ship: Ship): string[] {
  const [x, y] = triCentre(k);
  const out: string[] = [];
  for (const b of Object.keys(sim.fire ?? {})) {
    if (ship.roomAt(b)?.anchor !== room) continue;
    const [bx, by] = triCentre(b);
    if (Math.hypot(bx - x, by - y) <= EXTINGUISH_RADIUS) out.push(b);
  }
  return out;
}

/** Centre of a triangle key in world units (for the radius checks). */
function triCentre(k: string): Pt {
  return centroid(...parseCell(k));
}

/** Whether a triangle or one next to it is burning: a rescue of someone lying there is a danger (SM6 phase 10). */
export function burnsAdjacent(sim: FireView, k: string): boolean {
  if (squareFire(sim.fire, squareAnchor(k)) > 0) return true;
  const [i, j] = parseCell(k);
  for (const [ni, nj] of squareNeighbors(i, j)) if (squareFire(sim.fire, cellKey(ni, nj, 0)) > 0) return true;
  return false;
}
