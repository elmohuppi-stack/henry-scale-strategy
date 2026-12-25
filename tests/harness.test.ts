import { describe, expect, it } from 'vitest';
import { HARNESS_DAYS_DEFAULT, runShip } from './harness';

describe('headless harness', () => {
  // Game outcome only. Speed is not asserted: a wall-clock limit depends on the machine's load, not on the game.
  it('runs 30 game days of the example ship and nobody dies', () => {
    const stats = runShip();
    expect(stats.daysRun).toBe(HARNESS_DAYS_DEFAULT);
    expect(stats.deaths).toEqual([]);
  }, 600_000);

  it('is deterministic: the same seed gives the same run', () => {
    const a = runShip({ seed: 2, days: 3 });
    const b = runShip({ seed: 2, days: 3 });
    expect(b).toEqual(a);
  }, 600_000);
});
