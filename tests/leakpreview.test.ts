import { describe, expect, it } from 'vitest';
import { cellKey, neighbor, parseCell } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { wallRing } from './helpers/walls';

/** A closed room of 3 × 1 squares: floor, with a ring of wall tiles round it. */
function closedRoom(): Ship {
  const s = new Ship();
  for (let i = 0; i < 3; i++) for (let d = 0; d < 4; d++) s.setFloor(cellKey(i, 0, d), true);
  wallRing(s, 3, 1);
  return s;
}

describe('live leak dots (plan §5): a preview of a wall change, without changing the ship', () => {
  it('the closed room has no leak points to start with', () => {
    expect(closedRoom().leakPointList()).toEqual([]);
  });

  it('removing a boundary wall tile predicts leak points, and the ship is unchanged', () => {
    const s = closedRoom();
    const boundary = [...s.wallTiles].find((t) => {
      const [i, j, d] = parseCell(t);
      const [ni, nj, nd] = neighbor(i, j, d, 2);
      return s.floor.has(cellKey(ni, nj, nd));
    });
    expect(boundary).toBeDefined();
    const dots = s.leakPreview([boundary!], true);
    expect(dots.length).toBeGreaterThan(0);
    expect(s.leakPointList()).toEqual([]);
    expect(s.wallTiles.has(boundary!)).toBe(true);
  });

  it('building a wall tile inside a closed room predicts no leak points', () => {
    const s = closedRoom();
    expect(s.leakPreview([cellKey(1, 0, 0)], false)).toEqual([]);
  });
});
