import { CO2_STANDARD, O2_STANDARD } from '../../src/sim/constants';
import type { Ship } from '../../src/sim/ship';

/**
 * Test helper: keeps every room at standard air (O2 at least standard, CO2 at most standard).
 * For tests that are about eating, sleeping or jobs, so that a small test room does not suffocate them.
 * Tests of the air itself must not call this.
 */
export function keepAir(ship: Ship, sim: { o2: Record<string, number>; co2: Record<string, number> }): void {
  for (const r of ship.rooms()) {
    const n = r.cells.length;
    sim.o2[r.anchor] = Math.max(sim.o2[r.anchor] ?? 0, O2_STANDARD * n);
    sim.co2[r.anchor] = Math.min(sim.co2[r.anchor] ?? 0, CO2_STANDARD * n);
  }
}
