import { describe, expect, it } from 'vitest';
import { createDefaultShip } from '../src/sim/defaultShip';

describe('example ship layout (M5.6 phase 4)', () => {
  it('keeps all 48 machines and 13 rooms after the shapes were changed', () => {
    const ship = createDefaultShip();
    expect(ship.machineList().length).toBe(48);
    expect(ship.rooms().length).toBe(13);
  });
});
