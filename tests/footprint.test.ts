import { describe, expect, it } from 'vitest';
import { cellKey } from '../src/sim/grid';
import { machineCells, squareCells } from '../src/sim/machines';

describe('machine footprints (M5.6 phase 3)', () => {
  it('a footprint of any shape covers exactly its squares, four triangles each', () => {
    const bed = squareCells(3, 3, [[0, 0], [1, 0]]);
    expect(bed.length).toBe(8);
    expect(bed).toContain(cellKey(4, 3, 2));
    expect(bed).not.toContain(cellKey(3, 4, 0));
  });

  it('med beds are 1 × 2 squares, bunks stay one square (see the plan, step 3), a plus for radius 1', () => {
    expect(machineCells('koje', cellKey(2, 2, 0)).length).toBe(4); // a 2-square bunk breaks rescue and locker walks
    expect(machineCells('med', cellKey(2, 2, 0)).length).toBe(8); // two squares, four triangles each
    expect(machineCells('algentank', cellKey(2, 2, 0)).length).toBe(20); // radius 1: plus of five squares
  });
});
