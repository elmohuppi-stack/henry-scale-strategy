// Example ship from the mockup: rooms as polygons on lattice points (m, j).

import { cellKey, cellsInPolygon, centroid, EDGE_INDICES, edgeKey, edgeWorld, type Lattice, neighbor, parseCell } from './grid';
import { Ship } from './ship';

function trap(m0: number, m1: number, ja: number, jb: number, s0: number, s1: number): Lattice[] {
  const k = Math.abs(jb - ja);
  return [[m0, ja], [m1, ja], [m1 + s1 * k, jb], [m0 + s0 * k, jb]];
}

/** Room name → polygon. The corridor is called "c". */
export const DEFAULT_LAYOUT: Record<string, Lattice[]> = {
  c: [[21, 14], [127, 14], [128, 15], [127, 16], [21, 16], [20, 15]],
  E: [[13, 6], [29, 6], [21, 14], [20, 15], [21, 16], [28, 23], [12, 23], [4, 15]],
  R: trap(21, 55, 14, 4, +1, -1),
  Y: trap(55, 63, 14, 7, -1, +1),
  A: trap(63, 97, 14, 4, +1, -1),
  Q: trap(97, 105, 14, 5, -1, +1),
  S: trap(105, 127, 14, 8, +1, -1),
  W: trap(21, 45, 16, 23, +1, -1),
  H: trap(45, 57, 16, 27, -1, +1),
  F: trap(57, 91, 16, 25, +1, -1),
  M: trap(91, 99, 16, 23, -1, +1),
  L: trap(99, 127, 16, 22, +1, -1),
  B: [[121, 8], [131, 8], [138, 15], [131, 22], [121, 22], [127, 16], [128, 15], [127, 14]],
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
    for (const [c, r] of cellsInPolygon(poly)) if (!label.has(cellKey(c, r))) label.set(cellKey(c, r), name);
  }
  const ship = new Ship();
  for (const k of label.keys()) ship.setFloor(...parseCell(k), true);
  // Start: one continuous cable and pipe network across all cells
  for (const k of label.keys()) {
    ship.setCable(k, true);
    ship.setPipe(k, true);
  }

  // Walls between different rooms, doors to the corridor
  const toCorridor = new Map<string, { edge: string; x: number }[]>();
  for (const [k, name] of label) {
    const [c, r] = parseCell(k);
    for (const e of EDGE_INDICES) {
      const other = label.get(cellKey(...neighbor(c, r, e)));
      if (!other || other === name) continue;
      const edge = edgeKey(c, r, e);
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
  const [x1] = centroid(4, 15), [x2] = centroid(136, 15);
  return [(x1 + x2) / 2, centroid(70, 15)[1]];
}
