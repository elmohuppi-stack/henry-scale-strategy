import { describe, expect, it } from 'vitest';
import { cellKey } from '../src/sim/grid';
import { tileLayout } from '../src/sim/tiles';

/** Triangles of the square (i, j). */
const sq = (i: number, j: number): string[] => [0, 1, 2, 3].map((d) => cellKey(i, j, d));

/** Floor squares (0..w-1, 0..h-1) inside a ring of wall squares; `gap` leaves one ring square out of the wall. */
function box(w: number, h: number, gap?: string): { floor: Set<string>; walls: Set<string> } {
  const floor = new Set<string>();
  const walls = new Set<string>();
  for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) sq(i, j).forEach((k) => floor.add(k));
  for (let i = -1; i <= w; i++) {
    for (let j = -1; j <= h; j++) {
      const ring = i === -1 || j === -1 || i === w || j === h;
      if (ring && `${i},${j}` !== gap) sq(i, j).forEach((k) => walls.add(k));
    }
  }
  return { floor, walls };
}

describe('tile layouts: rooms and leak points (triangle-tiles plan, step 2)', () => {
  it('a closed box of wall squares is one room with no leak points', () => {
    const { floor, walls } = box(2, 2);
    const t = tileLayout(floor, walls);
    expect(t.rooms).toHaveLength(1);
    expect(t.rooms[0]).toHaveLength(16);
    expect(t.leaks.size).toBe(0);
  });

  it('a gap in the ring leaks, and the leak belongs to the room behind it', () => {
    const { floor, walls } = box(2, 2, '-1,0');
    const t = tileLayout(floor, walls);
    expect(t.rooms).toHaveLength(1);
    expect(t.leaks.size).toBeGreaterThan(0);
    for (const room of t.leaks.values()) expect(room).toBe(0);
  });

  it('a wall of whole squares across a corridor splits it into two rooms', () => {
    // a corridor of three squares; the middle square is a wall
    const floor = new Set<string>([...sq(0, 0), ...sq(2, 0)]);
    const walls = new Set<string>(sq(1, 0));
    const t = tileLayout(floor, walls);
    expect(t.rooms).toHaveLength(2);
    expect(t.roomOf.get(cellKey(0, 0, 0))).not.toBe(t.roomOf.get(cellKey(2, 0, 0)));
  });

  it('two floor triangles that only share a corner point are one room', () => {
    // the corner (0,0) is shared by square (0,0) and square (-1,-1); no wall between them
    const floor = new Set<string>([cellKey(0, 0, 0), cellKey(-1, -1, 2)]);
    expect(tileLayout(floor, new Set()).rooms).toHaveLength(1);
  });
});
