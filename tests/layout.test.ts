import { describe, expect, it } from 'vitest';
import { createDefaultShip } from '../src/sim/defaultShip';

describe('example ship layout (M5.6 phase 4)', () => {
  it('keeps all 72 machines (70 plus the hangar airlock pump and the laboratory emergency vent of phase 11) and 14 rooms (including the hangar airlock, the air machines and the System Terminal) after the shapes were changed', () => {
    const ship = createDefaultShip();
    expect(ship.machineList().length).toBe(72);
    expect(ship.rooms().length).toBe(14);
  });
});
