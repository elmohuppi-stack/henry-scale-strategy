// Whole voyages of the example ship. Slow (minutes): run with `npm run test:long`, not part of `npm test`.
import { beforeAll, describe, expect, it } from 'vitest';
import { BROKEN_AT } from '../../src/sim/constants';
import type { Ship } from '../../src/sim/ship';
import { createDefaultShip } from '../helpers/exampleShip';
import { HARNESS_DAYS_DEFAULT, runShip, type RunStats } from '../helpers/harness';

describe('30 game days with the ice collected', () => {
  // One run for all the checks below: each 30-day run takes about two minutes
  let ship: Ship;
  let stats: RunStats;
  beforeAll(() => {
    ship = createDefaultShip();
    stats = runShip({ ship });
  });

  it('runs all 30 days and nobody dies', () => {
    expect(stats.daysRun).toBe(HARNESS_DAYS_DEFAULT);
    expect(stats.deaths).toEqual([]);
  });

  it('water, food and air last', () => {
    expect(stats.minWater).toBeGreaterThan(0);
    expect(stats.minFood).toBeGreaterThan(0);
    expect(stats.foodDays).toBeGreaterThan(5);
    expect(stats.minAvgO2).toBeGreaterThan(15);
  });

  it('no machine is left broken, and the crew maintains and repairs', () => {
    expect(ship.machineList().filter((m) => ship.conditionOf(m.anchor) <= BROKEN_AT)).toEqual([]);
    expect(stats.log.some((l) => /maintained|repaired/.test(l))).toBe(true);
  });

  it('the log has a Day entry per day and no danger entries', () => {
    expect(stats.log.filter((l) => /^info: Day \d+ begins\.$/.test(l))).toHaveLength(30);
    // Exhaustion from the upkeep work (SM6 phase 3) is a crew danger the sim is allowed to produce
    expect(stats.log.some((l) => l.startsWith('danger:') && !l.includes('lost consciousness'))).toBe(false);
  });
});

it('without ice the water runs out within 30 days', () => {
  const stats = runShip({ grabIce: false });
  expect(stats.minWater).toBe(0);
  expect(stats.warnings.some((w) => w.includes('drinking water'))).toBe(true);
});
