// Planned construction (M5.5, step 2). Floor, walls, doors, cables and pipes are orders the crew carries out.
// An order is a plan until a crew member finishes it; only then does the ship change.
// Rules: docs/milestone 5.5 revamps.md, section 2.
// Overhaul step 5: a floor order is about a whole square, keyed by the square's anchor (its bottom triangle).

import { cellKey, EDGE_INDICES, edgeCells, neighbor, parseCell, squareAnchor, squareNeighbors } from './grid';
import type { Ship } from './ship';

export type OrderWhat = 'floor' | 'wall' | 'door' | 'cable' | 'pipe' | 'co2pipe' | 'machine' | 'hull' | 'airlockDoor';
/** build = make it, decon = take it down */
export type OrderMode = 'build' | 'decon';
/** key: a square's anchor for floor, a triangle for cable and pipe; an edge for wall and door; the anchor triangle for a machine */
export interface Order { mode: OrderMode; what: OrderWhat; key: string }

/** Work in real seconds at construction level 0 */
export const ORDER_WORK_S: Record<OrderWhat, number> = { floor: 1, wall: 1, door: 2, cable: 1, pipe: 1, co2pipe: 1, machine: 3, hull: 2, airlockDoor: 2 };
/** Extra work per outer edge that a floor order plates (or unplates) (SM6 phase 2) */
export const HULL_WORK_S = 1;
export const ORDER_NAMES: Record<OrderWhat, string> = { floor: 'floor', wall: 'wall', door: 'door', cable: 'cable', pipe: 'O2 pipe', co2pipe: 'CO2 pipe', machine: 'machine', hull: 'hull plating', airlockDoor: 'airlock door' };
export const ORDER_WHATS: OrderWhat[] = ['floor', 'wall', 'door', 'cable', 'pipe', 'co2pipe', 'machine', 'hull', 'airlockDoor'];
const ORDER_MODES: OrderMode[] = ['build', 'decon'];

/** The key an order is stored under: a floor order is the square, so any of its triangles names the same order. */
export function orderKey(what: OrderWhat, key: string): string {
  return what === 'floor' ? squareAnchor(key) : key;
}

export function orderId(o: Order): string {
  return `${o.mode}|${o.what}|${orderKey(o.what, o.key)}`;
}

/** Whether the thing the order is about is in place on the ship now. */
export function isBuilt(ship: Ship, o: Order): boolean {
  switch (o.what) {
    case 'floor': { const [i, j] = parseCell(o.key); return ship.hasSquare(i, j); }
    case 'wall': return ship.walls.has(o.key);
    case 'door': return ship.doors.has(o.key);
    case 'cable': return ship.cables.has(o.key);
    case 'pipe': return ship.pipes.has(o.key);
    case 'co2pipe': return ship.co2Pipes.has(o.key);
    case 'machine': return ship.machines.has(o.key);
    case 'hull': return ship.hull.has(o.key);
    case 'airlockDoor': return ship.airlockDoors.has(o.key);
  }
}

/** Whether a floor order's square is planned (any triangle of the plan key names it, so this checks the anchor order). */
function floorPlanned(ship: Ship, key: string): boolean {
  return ship.orders.has(orderId({ mode: 'build', what: 'floor', key }));
}

/**
 * The built square a crew member stands on to carry out an order. Walls and doors are worked from the built
 * side of their edge; floor from a built neighbor square; cables and pipes from their square or a built neighbor.
 * Null when nothing is built next to it, so these orders wait until there is floor to work from.
 */
export function orderStand(ship: Ship, o: Order): string | null {
  // A stand is a square: crew positions are square anchors, so the answer is always an anchor (overhaul step 5)
  const s = standOf(ship, o);
  return s === null ? null : squareAnchor(s);
}

function standOf(ship: Ship, o: Order): string | null {
  if (o.what === 'wall' || o.what === 'door' || o.what === 'hull' || o.what === 'airlockDoor') {
    const [a, b] = edgeCells(o.key);
    const ka = cellKey(...a);
    const kb = cellKey(...b);
    if (ship.floor.has(ka)) return ka;
    if (ship.floor.has(kb)) return kb;
    return null;
  }
  const [i, j] = parseCell(o.key);
  if (o.what === 'floor') {
    // A planned square is worked from a built neighbour square (a crew member cannot stand on what is not there)
    for (const [ni, nj] of squareNeighbors(i, j)) {
      if (ship.hasSquare(ni, nj)) return cellKey(ni, nj, 0);
    }
    return null;
  }
  if (ship.floor.has(o.key)) return o.key;
  // Planned cable or pipe: worked from a built neighbor (a crew member cannot stand on what is not there)
  const [, , d] = parseCell(o.key);
  for (const e of EDGE_INDICES) {
    const n = cellKey(...neighbor(i, j, d, e));
    if (ship.floor.has(n)) return n;
  }
  return null;
}

/** Why an order cannot be made, or null when it can. Only checks what is built and what is planned. */
export function orderProblem(ship: Ship, o: Order): string | null {
  const built = isBuilt(ship, o);
  if (o.mode === 'build' && built) return `The ${ORDER_NAMES[o.what]} is already there.`;
  if (o.mode === 'decon' && !built) return `There is no ${ORDER_NAMES[o.what]} to take down.`;
  if (o.mode === 'build' && o.what === 'hull' && ship.edgeKind(o.key) !== 'hull') return 'Plating goes on the outer hull only.';
  if (o.mode === 'build' && o.what === 'airlockDoor' && !ship.airlockAllowed(o.key)) return 'An airlock door needs an interior edge or a plated hull edge, with no machine on it.';
  // Cables and pipes need floor, built or planned. Walls and doors wait for a built side (see orderStand).
  if (o.mode === 'build' && (o.what === 'cable' || o.what === 'pipe' || o.what === 'co2pipe')) {
    const [i, j] = parseCell(o.key);
    const floorHere = ship.hasSquare(i, j) || floorPlanned(ship, squareAnchor(o.key));
    if (!floorHere) return 'Cables and pipes need floor first.';
  }
  return null;
}

/** Makes the change on the ship. Returns false when the ship does not allow it (the order is then dropped). */
export function applyOrder(ship: Ship, o: Order): boolean {
  const on = o.mode === 'build';
  switch (o.what) {
    case 'floor': {
      const [i, j] = parseCell(o.key);
      return ship.setSquare(i, j, on);
    }
    case 'wall':
      if (!on) ship.setDoor(o.key, false);
      return ship.setWall(o.key, on);
    case 'door': return ship.setDoor(o.key, on);
    case 'cable': return ship.setCable(o.key, on);
    case 'pipe': return ship.setPipe(o.key, on);
    case 'co2pipe': return ship.setCo2Pipe(o.key, on);
    case 'machine': return on ? false : ship.removeMachineAt(o.key); // machines are built from the build queue
    case 'hull': return ship.setPlate(o.key, on);
    case 'airlockDoor': return ship.setAirlockDoor(o.key, on);
  }
}

/**
 * Work in sim seconds for one order. A floor order also takes HULL_WORK_S for each outer side of the square it
 * creates (build) or opens (decon), because the crew plates those sides as part of the floor work.
 */
export function orderWork(ship: Ship, o: Order): number {
  let w = ORDER_WORK_S[o.what];
  if (o.what === 'floor') {
    const [i, j] = parseCell(o.key);
    let sides = 0;
    for (const [ni, nj] of squareNeighbors(i, j)) {
      const nFloor = ship.hasSquare(ni, nj);
      if (o.mode === 'build' ? !nFloor : nFloor) sides++;
    }
    w += HULL_WORK_S * sides;
  }
  return w;
}

/** Reads one order from saved data. Returns null for anything that is not a valid order. */
export function readOrder(v: unknown): Order | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!ORDER_MODES.includes(o.mode as OrderMode) || !ORDER_WHATS.includes(o.what as OrderWhat) || typeof o.key !== 'string') return null;
  const what = o.what as OrderWhat;
  return { mode: o.mode as OrderMode, what, key: orderKey(what, o.key) };
}
