// Example ship: rectangular rooms on the square grid.
// Room polygons use whole-square coordinates (x, y), converted to lattice points (2x, 2y).

import { cellKey, cellsInPolygon, centroid, EDGE_INDICES, edgeKey, edgeWorld, type Lattice, neighbor, parseCell } from './grid';
import { Ship } from './ship';

/** Rectangle in whole-square coordinates → lattice polygon. */
function rect(x0: number, y0: number, x1: number, y1: number): Lattice[] {
  return [[2 * x0, 2 * y0], [2 * x1, 2 * y0], [2 * x1, 2 * y1], [2 * x0, 2 * y1]];
}

/** Room name → polygon. The corridor is called "c". */
export const DEFAULT_LAYOUT: Record<string, Lattice[]> = {
  c: rect(0, 10, 56, 12),
  E: rect(0, 12, 10, 22),
  R: rect(10, 12, 22, 20),
  Y: rect(22, 12, 28, 20),
  A: rect(28, 12, 40, 20),
  Q: rect(40, 12, 46, 20),
  S: rect(46, 12, 56, 20),
  W: rect(10, 4, 20, 10),
  H: rect(20, 4, 28, 10),
  F: rect(28, 4, 40, 10),
  M: rect(40, 4, 46, 10),
  L: rect(46, 4, 56, 10),
  B: rect(56, 6, 66, 18),
};

/** Room, machine type, count: what gets placed in the example ship. */
const ROOM_MACHINES: [string, string, number][] = [
  ['B', 'konsole', 2],
  ['S', 'sensor', 2],
  ['R', 'reaktor', 1],
  ['R', 'kuehler', 1],
  ['E', 'triebwerk', 2],
  ['Q', 'koje', 5],
  ['M', 'med', 2],
  ['L', 'labor', 3],
  ['W', 'geschuetz', 2],
  ['A', 'algentank', 4],
  ['F', 'hydro', 4],
  ['H', 'schmelzer', 2],
  ['Y', 'aufbereiter', 2],
];

export function createDefaultShip(): Ship {
  const label = new Map<string, string>();
  for (const [name, poly] of Object.entries(DEFAULT_LAYOUT)) {
    for (const [i, j, d] of cellsInPolygon(poly)) {
      const k = cellKey(i, j, d);
      if (!label.has(k)) label.set(k, name);
    }
  }
  const ship = new Ship();
  for (const k of label.keys()) ship.setFloor(k, true);
  // Start: one continuous cable and pipe network across all cells
  for (const k of label.keys()) {
    ship.setCable(k, true);
    ship.setPipe(k, true);
  }

  // Walls between different rooms, doors to the corridor
  const toCorridor = new Map<string, { edge: string; x: number }[]>();
  for (const [k, name] of label) {
    const [i, j, d] = parseCell(k);
    for (const e of EDGE_INDICES) {
      const other = label.get(cellKey(...neighbor(i, j, d, e)));
      if (!other || other === name) continue;
      const edge = edgeKey(i, j, d, e);
      ship.setWall(edge, true);
      if (other === 'c') {
        const [a, b] = edgeWorld(edge);
        const list = toCorridor.get(name) ?? [];
        list.push({ edge, x: (a[0] + b[0]) / 2 + (a[1] + b[1]) * 0.001 });
        toCorridor.set(name, list);
      }
    }
  }
  for (const [name, list] of toCorridor) {
    list.sort((p, q) => p.x - q.x);
    const big = [...label.values()].filter((n) => n === name).length > 150;
    const picks = big ? [Math.floor(list.length * 0.3), Math.floor(list.length * 0.7)] : [list.length >> 1];
    for (const i of picks) ship.setDoor(list[i].edge, true);
  }

  // Machines: per room, cells sorted by distance from the room center, until the count is reached
  for (const [name, type, count] of ROOM_MACHINES) {
    const cells = [...label].filter(([, n]) => n === name).map(([k]) => k);
    let sx = 0, sy = 0;
    for (const k of cells) { const [x, y] = centroid(...parseCell(k)); sx += x; sy += y; }
    const mx = sx / cells.length, my = sy / cells.length;
    const sorted = cells
      .map((k) => { const [x, y] = centroid(...parseCell(k)); return { k, d: Math.hypot(x - mx, y - my) }; })
      .sort((a, b) => a.d - b.d);
    let placed = 0;
    for (const { k } of sorted) {
      if (placed >= count) break;
      if (ship.placeMachine(k, type)) placed++;
    }
  }
  return ship;
}

/** Center of the example ship (for the camera). */
export function defaultShipCenter(): [number, number] {
  return [33, 12];
}
