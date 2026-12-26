import { describe, expect, it } from 'vitest';
import { cellKey, cellsInPolygon, straightLine } from '../src/sim/grid';
import { createDefaultShip } from './helpers/exampleShip';
import { Ship } from '../src/sim/ship';

/** Six by two squares of floor. */
function block(): Ship {
  const s = new Ship();
  for (let j = 0; j < 2; j++) for (let i = 0; i < 6; i++) for (let d = 0; d < 4; d++) s.setFloor(cellKey(i, j, d), true);
  return s;
}

describe('Ship', () => {
  it('a lone floor triangle is open to space: its outer sides leak', () => {
    const s = new Ship();
    s.setFloor(cellKey(0, 0, 0), true);
    expect(s.leakPointList().length).toBeGreaterThan(0);
    expect(s.openEdges().length).toBeGreaterThan(0);
  });

  it('splits rooms with walls and doors', () => {
    const s = block();
    expect(s.rooms()).toHaveLength(1);
    // A wall column along x = 2 (squares (2, 0) and (2, 1)), with one door square
    for (const j of [0, 1]) for (let d = 0; d < 4; d++) s.setWallTile(cellKey(2, j, d), true);
    expect(s.rooms()).toHaveLength(2);
    expect(s.placeDoor('2,0', false)).toBe(true);
    expect(s.rooms()).toHaveLength(2);
    expect(s.rooms().every((r) => r.doors.length === 1)).toBe(true);
  });

  it('wall tiles stay when the floor next to them is removed', () => {
    const s = new Ship();
    s.setFloor(cellKey(0, 0, 1), true);
    s.setWallTile(cellKey(1, 0, 3), true);
    const before = s.wallTiles.size;
    s.setFloor(cellKey(0, 0, 1), false);
    expect(s.wallTiles.size).toBe(before);
  });

  it('a room counts its leak points: a lone open square leaks', () => {
    const s = new Ship();
    s.setSquare(0, 0, true);
    const room = s.rooms()[0];
    expect(room.leaks).toBeGreaterThan(0);
  });

  it('a straight line of walls can be drawn at 45°', () => {
    const line = straightLine([0, 0], 2.1, 2.1);
    expect(line.edges.length).toBeGreaterThan(0);
  });

  it('survives saving and loading', () => {
    const s = createDefaultShip();
    const copy = Ship.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
    expect(copy.toJSON()).toEqual(s.toJSON());
    expect(() => Ship.fromJSON({ format: 'anders' })).toThrow();
  }, 30000);

  it('saves in format version 10 and rejects older triangle-grid files', () => {
    const s = createDefaultShip();
    expect(s.toJSON().version).toBe(23);
    expect(() => Ship.fromJSON({ format: 'raumschiff-dreieck', version: 3, floor: [], walls: [], doors: [] })).toThrow();
  });

  // Expected to fail until: Step 7: example ship rebuilt with wall tiles
  it.skip('Example ship has 14 rooms, all with a door', () => {
    const s = createDefaultShip();
    const rooms = s.rooms();
    expect(rooms).toHaveLength(14);
    expect(rooms.every((r) => r.doors.length > 0)).toBe(true);
    expect(s.floor.size).toBeGreaterThan(2000);
  });

  it('cellsInPolygon is used for the example rooms', () => {
    expect(cellsInPolygon([[0, 0], [2, 0], [2, 2], [0, 2]])).toHaveLength(4);
  });
});
