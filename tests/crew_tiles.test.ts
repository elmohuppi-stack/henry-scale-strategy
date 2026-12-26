import { describe, expect, it } from 'vitest';
import { cellKey, squareAnchor } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { findPath, type Walkable } from '../src/sim/path';
import { wallRing } from './helpers/walls';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);

function room(cols: number, rows: number): Ship {
  const s = new Ship();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) for (let d = 0; d < 4; d++) s.setFloor(K(i, j, d), true);
  wallRing(s, cols, rows);
  return s;
}

function walk(): Walkable {
  return { closedDoors: new Set(), occ: new Map() };
}

describe('crew on triangle tiles (step 4)', () => {
  it('a path goes around a wall square and never stands on it', () => {
    const s = room(7, 3);
    // A full wall square in the middle of the room
    for (let d = 0; d < 4; d++) expect(s.setWallTile(K(3, 1, d), true)).toBe(true);
    const path = findPath(s, K(0, 1, 0), K(6, 1, 0), walk());
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(7);
    for (const k of path!) {
      const [i, j] = squareAnchor(k).split(',').map(Number);
      expect(s.hasSquare(i, j)).toBe(true);
      expect(s.isWallSquare(`${i},${j}`)).toBe(false);
    }
  });

  it('a two-square door group across a two-square wall: crew pass through it, and it splits two rooms', () => {
    const s = new Ship();
    // Two sides (cols 0–4 and 7–11) with a two-square wall (cols 5–6) between them; row 1 is open floor for the door
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 12; i++) {
        if ((i === 5 || i === 6) && j !== 1) continue;
        for (let d = 0; d < 4; d++) s.setFloor(K(i, j, d), true);
      }
    }
    wallRing(s, 12, 3);
    for (const i of [5, 6]) for (const j of [0, 2]) for (let d = 0; d < 4; d++) s.setWallTile(K(i, j, d), true);
    // The open floor in row 1 joins the two sides until the door group is set
    expect(s.rooms()).toHaveLength(1);
    expect(s.setDoorGroup(['5,1', '6,1'])).toBe(true);
    expect(s.rooms()).toHaveLength(2);
    const path = findPath(s, K(0, 1, 0), K(11, 1, 0), walk());
    expect(path).not.toBeNull();
    expect(path).toContain('5,1,0');
    expect(path).toContain('6,1,0');
  });
});
