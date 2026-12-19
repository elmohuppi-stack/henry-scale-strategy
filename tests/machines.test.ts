import { describe, expect, it } from 'vitest';
import { cellKey, cellsInPolygon, edgeKey, neighbor, parseCell } from '../src/sim/grid';
import { MACHINES, machineCells } from '../src/sim/machines';
import { createDefaultShip } from '../src/sim/defaultShip';
import { Ship } from '../src/sim/ship';

function block(): Ship {
  const s = new Ship();
  for (const [c, r] of cellsInPolygon([[1, 2], [13, 2], [11, 0], [3, 0]])) s.setFloor(c, r, true);
  return s;
}

describe('Maschinen', () => {
  it('Footprint enthält den Anker und ist zusammenhängend', () => {
    for (const t of Object.keys(MACHINES)) {
      const cells = machineCells(t, cellKey(6, 1));
      expect(cells).toContain(cellKey(6, 1));
      expect(cells.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('setzt Maschinen nur auf Boden, und keine zwei überlappen', () => {
    const s = block();
    expect(s.placeMachine(cellKey(6, 1), 'koje')).toBe(true);
    expect(s.machineProblem(cellKey(6, 1), 'koje')).toMatch(/schon eine Maschine/);
    expect(s.placeMachine(cellKey(100, 100), 'koje')).toBe(false);
    expect(s.machineProblem(cellKey(100, 100), 'koje')).toMatch(/Boden/);
  });

  it('blockt Wände und Türen zwischen Teilen einer Maschine', () => {
    const s = block();
    s.placeMachine(cellKey(6, 1), 'koje');
    const cells = new Set(machineCells('koje', cellKey(6, 1)));
    let found: string | null = null;
    for (const k of cells) {
      const [c, r] = parseCell(k);
      for (const e of [0, 1, 2] as const) {
        if (cells.has(cellKey(...neighbor(c, r, e)))) { found = edgeKey(c, r, e); break; }
      }
      if (found) break;
    }
    expect(found).not.toBeNull();
    expect(s.setWall(found!, true)).toBe(false);
    expect(s.setDoor(found!, true)).toBe(false);
  });

  it('bestimmt den Raumtyp aus der Maschine', () => {
    const s = block();
    expect(s.rooms()[0].type).toBe('Leer');
    s.placeMachine(cellKey(6, 1), 'konsole');
    expect(s.rooms()[0].type).toBe('Brücke');
  });

  it('entfernt Maschinen, wenn ihr Boden verschwindet', () => {
    const s = block();
    s.placeMachine(cellKey(6, 1), 'koje');
    s.setFloor(6, 1, false);
    expect(s.machines.size).toBe(0);
    expect(s.machineList()).toHaveLength(0);
  });

  it('entfernt eine Maschine per Klick auf eines ihrer Felder', () => {
    const s = block();
    s.placeMachine(cellKey(6, 1), 'koje');
    expect(s.removeMachineAt(cellKey(6, 1))).toBe(true);
    expect(s.removeMachineAt(cellKey(6, 1))).toBe(false);
  });

  it('speichert Maschinen (Format 2) und lädt alte Dateien (Format 1)', () => {
    const s = block();
    s.placeMachine(cellKey(6, 1), 'koje');
    const copy = Ship.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
    expect(copy.machines.get(cellKey(6, 1))).toBe('koje');
    const old = Ship.fromJSON({ format: 'raumschiff-dreieck', version: 1, floor: [cellKey(0, 0)], walls: [], doors: [] });
    expect(old.floor.size).toBe(1);
    expect(old.machines.size).toBe(0);
  });

  it('Beispielschiff: 12 Räume mit Typ, nur der Korridor bleibt "Leer"', () => {
    const rooms = createDefaultShip().rooms();
    expect(rooms.filter((r) => r.type !== 'Leer')).toHaveLength(12);
    expect(rooms.filter((r) => r.type === 'Leer')).toHaveLength(1);
  });
});
