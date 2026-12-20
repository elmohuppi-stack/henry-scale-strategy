import { describe, expect, it } from 'vitest';
import { cellsInPolygon, edgeKey, latticeToWorld, straightLine } from '../src/sim/grid';
import { createDefaultShip } from '../src/sim/defaultShip';
import { Ship } from '../src/sim/ship';

function block(): Ship {
  // Rectangle-like strip: 2 rows
  const s = new Ship();
  for (const [c, r] of cellsInPolygon([[1, 2], [13, 2], [11, 0], [3, 0]])) s.setFloor(c, r, true);
  return s;
}

describe('Ship', () => {
  it('detects the hull automatically', () => {
    const s = new Ship();
    s.setFloor(0, 0, true);
    expect(s.hullEdges()).toHaveLength(3);
    s.setFloor(1, 0, true);
    expect(s.hullEdges()).toHaveLength(4);
    expect(s.edgeKind(edgeKey(0, 0, 1))).toBe('open');
  });

  it('allows walls and doors only on interior edges', () => {
    const s = new Ship();
    s.setFloor(0, 0, true);
    expect(s.setWall(edgeKey(0, 0, 1), true)).toBe(false);
    s.setFloor(1, 0, true);
    expect(s.setWall(edgeKey(0, 0, 1), true)).toBe(true);
    expect(s.setDoor(edgeKey(0, 0, 1), true)).toBe(true);
    expect(s.walls.size).toBe(0);
    expect(s.edgeKind(edgeKey(0, 0, 1))).toBe('door');
  });

  it('splits rooms with walls and doors', () => {
    const s = block();
    expect(s.rooms()).toHaveLength(1);
    // No vertical walls: a diagonal wall from the top (7,0) down to (9,2)
    const cut = straightLine([7, 0], ...latticeToWorld([9, 2])).edges;
    expect(cut).toHaveLength(2);
    for (const e of cut) s.setWall(e, true);
    expect(s.rooms()).toHaveLength(2);
    s.setDoor(cut[0], true);
    expect(s.rooms()).toHaveLength(2);
    expect(s.rooms().every((r) => r.doors.length === 1)).toBe(true);
  });

  it('removes walls when floor is removed', () => {
    const s = new Ship();
    s.setFloor(0, 0, true); s.setFloor(1, 0, true);
    s.setWall(edgeKey(0, 0, 1), true);
    s.setFloor(1, 0, false);
    expect(s.walls.size).toBe(0);
  });

  it('survives saving and loading', () => {
    const s = createDefaultShip();
    const copy = Ship.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
    expect(copy.toJSON()).toEqual(s.toJSON());
    expect(() => Ship.fromJSON({ format: 'anders' })).toThrow();
  });

  it('Example ship has 13 rooms, all with a door', () => {
    const s = createDefaultShip();
    const rooms = s.rooms();
    expect(rooms).toHaveLength(13);
    expect(rooms.every((r) => r.doors.length > 0)).toBe(true);
    expect(s.floor.size).toBeGreaterThan(2000);
  });
});
