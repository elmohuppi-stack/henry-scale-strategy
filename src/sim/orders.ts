// Planned construction (M5.5, step 2). Floor, walls, doors, cables and pipes are orders the crew carries out.
// An order is a plan until a crew member finishes it; only then does the ship change.
// Rules: docs/milestone 5.5 revamps.md, section 2.
// Triangle tiles (step 4): floor and wall orders are per triangle, each a quarter of the old square work. A stand
// is a walkable square (all four triangles floor) whose 3 × 3 neighbourhood holds the target.

import { cellKey, EDGE_INDICES, neighbor, parseCell, squareAnchor, subTiles } from './grid';
import type { Ship } from './ship';

export type OrderWhat = 'floor' | 'wall' | 'door' | 'cable' | 'pipe' | 'co2pipe' | 'machine' | 'airlockDoor' | 'diagonalDoor';
/** build = make it, decon = take it down */
export type OrderMode = 'build' | 'decon';
/** key: a square's anchor for floor, a triangle for cable and pipe; an edge for wall and door; the anchor triangle for a machine */
export interface Order { mode: OrderMode; what: OrderWhat; key: string }

/** Work in real seconds at construction level 0 */
export const ORDER_WORK_S: Record<OrderWhat, number> = { floor: 0.25, wall: 0.25, door: 2, cable: 1, pipe: 1, co2pipe: 1, machine: 3, airlockDoor: 2, diagonalDoor: 4 };
/** Extra work per outer edge that a floor order plates (or unplates) (SM6 phase 2) */
export const HULL_WORK_S = 1;
export const ORDER_NAMES: Record<OrderWhat, string> = { floor: 'floor', wall: 'wall', door: 'door', cable: 'cable', pipe: 'O2 pipe', co2pipe: 'CO2 pipe', machine: 'machine', airlockDoor: 'airlock door', diagonalDoor: 'diagonal door' };
export const ORDER_WHATS: OrderWhat[] = ['floor', 'wall', 'door', 'cable', 'pipe', 'co2pipe', 'machine', 'airlockDoor', 'diagonalDoor'];

/** The two squares of a diagonal door order, from its key ("i,j;i2,j2"). */
export function diagonalSquares(key: string): string[] {
  return key.split(';');
}
/** The key of a diagonal door order for two squares (sorted, so the same pair always gives the same order). */
export function diagonalKey(a: string, b: string): string {
  return [a, b].sort().join(';');
}
const ORDER_MODES: OrderMode[] = ['build', 'decon'];

/** The key an order is stored under: a floor or wall order is its triangle, the others their edge, cell or anchor. */
export function orderKey(_what: OrderWhat, key: string): string {
  return key;
}

export function orderId(o: Order): string {
  return `${o.mode}|${o.what}|${orderKey(o.what, o.key)}`;
}

/** Whether the thing the order is about is in place on the ship now. */
export function isBuilt(ship: Ship, o: Order): boolean {
  switch (o.what) {
    case 'floor': return ship.floor.has(o.key);
    case 'wall': return ship.wallTiles.has(o.key);
    case 'door': return ship.doorAt(o.key) !== undefined;
    case 'cable': return ship.cables.has(o.key);
    case 'pipe': return ship.pipes.has(o.key);
    case 'co2pipe': return ship.co2Pipes.has(o.key);
    case 'machine': return ship.machines.has(o.key);
    case 'airlockDoor': return ship.doorAt(o.key)?.airlock === true;
    case 'diagonalDoor': return ship.doorAt(diagonalSquares(o.key)[0])?.squares.length === 2;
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
  if (o.what === 'floor' || o.what === 'wall') {
    // A walkable square whose 3 × 3 neighbourhood holds the target triangle
    const [i, j] = parseCell(o.key);
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        if (ship.hasSquare(i + di, j + dj)) return cellKey(i + di, j + dj, 0);
      }
    }
    return null;
  }
  if (o.what === 'door' || o.what === 'airlockDoor' || o.what === 'diagonalDoor') {
    // A door is worked from a walkable square next to its square (a door square is itself walkable, so it counts)
    const [i, j] = (o.what === 'diagonalDoor' ? diagonalSquares(o.key)[0] : o.key).split(',').map(Number);
    for (const [di, dj] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (ship.hasSquare(i + di, j + dj)) return cellKey(i + di, j + dj, 0);
    }
    return null;
  }
  const [i, j] = parseCell(o.key);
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
  if (o.mode === 'build' && (o.what === 'floor' || o.what === 'wall')) {
    const [i, j] = parseCell(o.key);
    const occ = ship.derive().occ;
    if (subTiles(i, j).some((k) => occ.has(cellKey(...k)))) return 'Clear the square first.';
  }
  if (o.mode === 'build' && o.what === 'airlockDoor' && !ship.canDoorSquare(o.key, true)) return 'An airlock door needs a room on one side and open space or a room on the other, with no machine in its square.';
  if (o.mode === 'build' && o.what === 'door' && !ship.canDoorSquare(o.key, false)) return 'A door needs a room on each side of its square, with no machine in it.';
  if (o.mode === 'build' && o.what === 'diagonalDoor' && !ship.canDiagonalDoor(diagonalSquares(o.key))) return 'A diagonal door needs two squares along a wall strip, with a room on each side and no machine in them.';
  // Cables and pipes need floor, built or planned. Walls and doors wait for a built side (see orderStand).
  if (o.mode === 'build' && (o.what === 'cable' || o.what === 'pipe' || o.what === 'co2pipe')) {
    const floorHere = ship.floor.has(o.key) || floorPlanned(ship, o.key);
    if (!floorHere) return 'Cables and pipes need floor first.';
  }
  return null;
}

/** Makes the change on the ship. Returns false when the ship does not allow it (the order is then dropped). */
export function applyOrder(ship: Ship, o: Order): boolean {
  const on = o.mode === 'build';
  switch (o.what) {
    case 'floor': return ship.setFloor(o.key, on);
    case 'wall': return ship.setWallTile(o.key, on);
    case 'door': return on ? ship.placeDoor(o.key, false) : ship.removeDoor(o.key);
    case 'cable': return ship.setCable(o.key, on);
    case 'pipe': return ship.setPipe(o.key, on);
    case 'co2pipe': return ship.setCo2Pipe(o.key, on);
    case 'machine': return on ? false : ship.removeMachineAt(o.key); // machines are built from the build queue
    case 'airlockDoor': return on ? ship.placeDoor(o.key, true) : ship.removeDoor(o.key);
    case 'diagonalDoor': return on ? ship.setDiagonalDoor(diagonalSquares(o.key)) : ship.removeDoor(diagonalSquares(o.key)[0]);
  }
}

/** Work in sim seconds for one order (a floor or wall triangle is a quarter of a square). */
export function orderWork(_ship: Ship, o: Order): number {
  return ORDER_WORK_S[o.what];
}

/** Reads one order from saved data. Returns null for anything that is not a valid order. */
export function readOrder(v: unknown): Order | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!ORDER_MODES.includes(o.mode as OrderMode) || !ORDER_WHATS.includes(o.what as OrderWhat) || typeof o.key !== 'string') return null;
  const what = o.what as OrderWhat;
  return { mode: o.mode as OrderMode, what, key: orderKey(what, o.key) };
}
