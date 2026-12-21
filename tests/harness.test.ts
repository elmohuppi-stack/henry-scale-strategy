import { describe, expect, it } from 'vitest';
import { HARNESS_DAYS_DEFAULT, HARNESS_TIME_LIMIT_MS, runShip } from './harness';

describe('headless harness', () => {
  it('runs 30 game days of the example ship and nobody dies', () => {
    const t0 = Date.now();
    const stats = runShip();
    const ms = Date.now() - t0;
    expect(stats.daysRun).toBe(HARNESS_DAYS_DEFAULT);
    expect(stats.deaths).toEqual([]);
    expect(ms).toBeLessThan(HARNESS_TIME_LIMIT_MS);
  }, HARNESS_TIME_LIMIT_MS);

  it('is deterministic: the same seed gives the same run', () => {
    const a = runShip({ seed: 2, days: 3 });
    const b = runShip({ seed: 2, days: 3 });
    expect(b).toEqual(a);
  }, HARNESS_TIME_LIMIT_MS);
});
