import { describe, expect, it } from 'vitest';
import { cellsInPolygon, edgeKey, latticeToWorld, straightLine } from '../src/sim/grid';
import { createDefaultShip } from '../src/sim/defaultShip';
import { Ship } from '../src/sim/ship';

function block(): Ship {
  // Rechteck-ähnlicher Streifen: 2 Zeilen
  const s = new Ship();
  for (const [c, r] of cellsInPolygon([[1, 2], [13, 2], [11, 0], [3, 0]])) s.setFloor(c, r, true);
  return s;
}

describe('Schiff', () => {
  it('erkennt die Hülle automatisch', () => {
    const s = new Ship();
    s.setFloor(0, 0, true);
    expect(s.hullEdges()).toHaveLength(3);
    s.setFloor(1, 0, true);
    expect(s.hullEdges()).toHaveLength(4);
    expect(s.edgeKind(edgeKey(0, 0, 1))).toBe('offen');
  });

  it('erlaubt Wände und Türen nur auf Innenkanten', () => {
    const s = new Ship();
    s.setFloor(0, 0, true);
    expect(s.setWall(edgeKey(0, 0, 1), true)).toBe(false);
    s.setFloor(1, 0, true);
    expect(s.setWall(edgeKey(0, 0, 1), true)).toBe(true);
    expect(s.setDoor(edgeKey(0, 0, 1), true)).toBe(true);
    expect(s.walls.size).toBe(0);
    expect(s.edgeKind(edgeKey(0, 0, 1))).toBe('tür');
  });

  it('teilt Räume durch Wände und Türen', () => {
    const s = block();
    expect(s.rooms()).toHaveLength(1);
    // Senkrecht geht nicht: eine schräge Wand von oben (7,0) nach unten (9,2)
    const cut = straightLine([7, 0], ...latticeToWorld([9, 2])).edges;
    expect(cut).toHaveLength(2);
    for (const e of cut) s.setWall(e, true);
    expect(s.rooms()).toHaveLength(2);
    s.setDoor(cut[0], true);
    expect(s.rooms()).toHaveLength(2);
    expect(s.rooms().every((r) => r.doors.length === 1)).toBe(true);
  });

  it('räumt Wände auf, wenn Boden entfernt wird', () => {
    const s = new Ship();
    s.setFloor(0, 0, true); s.setFloor(1, 0, true);
    s.setWall(edgeKey(0, 0, 1), true);
    s.setFloor(1, 0, false);
    expect(s.walls.size).toBe(0);
  });

  it('übersteht Speichern und Laden', () => {
    const s = createDefaultShip();
    const copy = Ship.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
    expect(copy.toJSON()).toEqual(s.toJSON());
    expect(() => Ship.fromJSON({ format: 'anders' })).toThrow();
  });

  it('Beispielschiff hat 13 Räume, alle mit Tür', () => {
    const s = createDefaultShip();
    const rooms = s.rooms();
    expect(rooms).toHaveLength(13);
    expect(rooms.every((r) => r.doors.length > 0)).toBe(true);
    expect(s.floor.size).toBeGreaterThan(2000);
  });
});
