// Triangle tiles (triangle-tiles plan, step 2): rooms and leak points from a set of floor triangles and a set of wall
// triangles. Pure functions: they change nothing in the ship. Air touches through shared lattice points (grid.ts touching),
// so a wall is airtight only where no point is touched by both floor and space.

import { leakPoints, touching } from './grid';

export interface TileLayout {
  /** Rooms: connected groups of floor triangles, each sorted; rooms are ordered by their smallest triangle key */
  rooms: string[][];
  /** Triangle key -> room index (floor triangles only) */
  roomOf: Map<string, number>;
  /** Leak point key -> room index of a floor triangle touching it (rooms with leak points are exposed) */
  leaks: Map<string, number>;
}

/** Rooms and leak points of a layout. A triangle is floor, wall, or space (in neither set). */
/** The rooms only: connected floor triangles, not through walls. Cheaper than tileLayout (no leak points). */
export function roomsOnly(floor: ReadonlySet<string>, walls: ReadonlySet<string>): { rooms: string[][]; roomOf: Map<string, number> } {
  const rooms: string[][] = [];
  const roomOf = new Map<string, number>();
  for (const start of [...floor].sort()) {
    if (roomOf.has(start)) continue;
    const id = rooms.length;
    const room: string[] = [];
    const stack = [start];
    roomOf.set(start, id);
    while (stack.length) {
      const k = stack.pop()!;
      room.push(k);
      for (const n of touching(k)) {
        if (!floor.has(n) || walls.has(n) || roomOf.has(n)) continue;
        roomOf.set(n, id);
        stack.push(n);
      }
    }
    rooms.push(room.sort());
  }
  return { rooms, roomOf };
}

export function tileLayout(floor: ReadonlySet<string>, walls: ReadonlySet<string>): TileLayout {
  const { rooms, roomOf } = roomsOnly(floor, walls);
  const leaks = new Map<string, number>();
  for (const [point, tri] of leakPoints((k) => floor.has(k), (k) => walls.has(k), floor)) {
    leaks.set(point, roomOf.get(tri)!);
  }
  return { rooms, roomOf, leaks };
}
