import { describe, expect, it } from 'vitest';
import { cellKey, parseCell } from '../src/sim/grid';
import { MACHINES, machineCells } from '../src/sim/machines';
import { createDefaultShip } from './helpers/exampleShip';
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

  it('blocks doors on a square with a machine in it', () => {
    const s = block();
    s.placeMachine(A, 'koje');
    const [i, j] = parseCell([...machineCells('koje', A)][0]);
    const sq = `${i},${j}`;
    expect(s.canDoorSquare(sq, false)).toBe(false);
    expect(s.canDoorSquare(sq, true)).toBe(false);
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
