import { describe, expect, it } from 'vitest';
import { cellKey, edgeKey, EDGE_INDICES, neighbor, parseCell } from '../src/sim/grid';
import { MACHINES, machineCells } from '../src/sim/machines';
import { createDefaultShip } from '../src/sim/defaultShip';
import { Ship } from '../src/sim/ship';

/** Six by two squares of floor. */
function block(): Ship {
  const s = new Ship();
  for (let j = 0; j < 2; j++) for (let i = 0; i < 6; i++) for (let d = 0; d < 4; d++) s.setFloor(cellKey(i, j, d), true);
  return s;
}

const A = cellKey(3, 0, 0); // anchor of a machine on square (3, 0)

describe('Machines', () => {
  it('footprint contains the anchor and covers whole squares', () => {
    for (const t of Object.keys(MACHINES)) {
      const cells = machineCells(t, A);
      expect(cells).toContain(A);
      expect(cells.length % 4).toBe(0);
      expect(cells.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('places machines only on floor, and no two overlap', () => {
    const s = block();
    expect(s.placeMachine(A, 'koje')).toBe(true);
    expect(s.machineProblem(A, 'koje')).toMatch(/already stands here/);
    expect(s.placeMachine(cellKey(100, 100, 0), 'koje')).toBe(false);
    expect(s.machineProblem(cellKey(100, 100, 0), 'koje')).toMatch(/floor/);
  });

  it('blocks walls and doors between triangles of one machine', () => {
    const s = block();
    s.placeMachine(A, 'koje');
    const cells = new Set(machineCells('koje', A));
    let found: string | null = null;
    for (const k of cells) {
      const [i, j, d] = parseCell(k);
      for (const e of EDGE_INDICES) {
        if (cells.has(cellKey(...neighbor(i, j, d, e)))) { found = edgeKey(i, j, d, e); break; }
      }
      if (found) break;
    }
    expect(found).not.toBeNull();
    expect(s.setWall(found!, true)).toBe(false);
    expect(s.setDoor(found!, true)).toBe(false);
  });

  it('determines the room type from the machine', () => {
    const s = block();
    expect(s.rooms()[0].type).toBe('Empty');
    s.placeMachine(A, 'konsole');
    expect(s.rooms()[0].type).toBe('Bridge');
  });

  it('removes machines when their floor disappears', () => {
    const s = block();
    s.placeMachine(A, 'koje');
    s.setFloor(A, false);
    expect(s.machines.size).toBe(0);
    expect(s.machineList()).toHaveLength(0);
  });

  it('removes a machine by clicking one of its triangles', () => {
    const s = block();
    s.placeMachine(A, 'koje');
    expect(s.removeMachineAt(cellKey(3, 0, 2))).toBe(true);
    expect(s.removeMachineAt(A)).toBe(false);
  });

  it('saves machines and loads them again', () => {
    const s = block();
    s.placeMachine(A, 'koje');
    const copy = Ship.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
    expect(copy.machines.get(A)).toBe('koje');
  });

  it('Example ship: all 14 rooms have a type; the corridor is an air outlet room (its vents)', () => {
    const rooms = createDefaultShip().rooms();
    expect(rooms.filter((r) => r.type !== 'Empty')).toHaveLength(14);
    expect(rooms.filter((r) => r.type === 'Empty')).toHaveLength(0);
    expect(rooms.filter((r) => r.type === 'Air outlet')).toHaveLength(1);
  });
});
