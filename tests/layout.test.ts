import { describe, expect, it } from 'vitest';
import { createDefaultShip } from '../src/sim/defaultShip';

describe('example ship layout (M5.6 phase 4)', () => {
  it('keeps all 69 machines (68 plus the suit locker of phase 6) and 13 rooms (including the air machines and the System Terminal) after the shapes were changed', () => {
    const ship = createDefaultShip();
    expect(ship.machineList().length).toBe(69);
    expect(ship.rooms().length).toBe(13);
  });
});
