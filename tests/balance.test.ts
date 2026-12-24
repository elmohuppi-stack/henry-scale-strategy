// Balance regression (SM6 phase 12, spec §4.3): the example ship with events on, 30 game days, seeds 1–5.
// Slow (several minutes): run with `npx vitest run tests/balance.test.ts`. Not in `npm test`.
import { describe, expect, it } from 'vitest';
import { balanceRow } from './balance';

const SEEDS = 5;
const TIMEOUT = 3_600_000;

describe('balance regression, seeds 1–5', () => {
  it('Calm: at least 4 of 5 seeds without a death, and the O2 stock never runs out', () => {
    const row = balanceRow('calm', SEEDS, 1);
    expect(row.zeroDeathSeeds).toBeGreaterThanOrEqual(4);
    expect(row.o2OutSeeds).toBe(0);
  }, TIMEOUT);

  it('Normal: mean deaths at most 1.5, and at most one death in at least 3 of 5 seeds', () => {
    const row = balanceRow('normal', SEEDS, 1);
    expect(row.meanDeaths).toBeLessThanOrEqual(1.5);
    expect(row.upToOneSeeds).toBeGreaterThanOrEqual(3);
  }, TIMEOUT);
});
