// The event director over several game days. Slow: run with `npm run test:long`, not part of `npm test`.
import { describe, expect, it } from 'vitest';
import { DAY_SECONDS } from '../../src/sim/constants';
import { seeded } from '../../src/sim/rng';
import { createSim, DT, stepSim } from '../../src/sim/world';
import { createDefaultShip } from '../helpers/exampleShip';
import { runShip } from '../helpers/harness';

/** Runs `days` game days with the director on and returns its history. */
function historyOf(seed: number, days: number, difficulty: 'calm' | 'normal' = 'normal') {
  const ship = createDefaultShip();
  const sim = createSim(ship, seeded(seed));
  sim.director.enabled = true;
  sim.director.difficulty = difficulty;
  const steps = Math.round((days * DAY_SECONDS) / DT);
  for (let n = 0; n < steps; n++) stepSim(ship, sim, DT);
  return sim.director.history;
}

/** Normal: day 1 is quiet, and days 2 to 4 only have cost-1 events. */
function expectGentleStart(history: { id: string; t: number }[]): void {
  for (const h of history) {
    expect(h.t).toBeGreaterThanOrEqual(DAY_SECONDS);
    if (h.t < 4 * DAY_SECONDS) expect(['cable', 'filter']).toContain(h.id);
  }
}

describe('event director over several days (SM6 phase 9)', () => {
  it('Normal, seed 1, 10 days: gentle start, and events never closer than the minimum gap (20 sim s)', () => {
    const h = historyOf(1, 10);
    expect(h.length).toBeGreaterThan(0);
    expectGentleStart(h);
    for (let i = 1; i < h.length; i++) expect(h[i].t - h[i - 1].t).toBeGreaterThanOrEqual(20 - 0.5);
  });

  it('Normal, seeds 2 and 3, 4 days: gentle start', () => {
    for (const seed of [2, 3]) expectGentleStart(historyOf(seed, 4));
  });

  it('the calm setting has its own quiet days (two)', () => {
    expect(historyOf(1, 2, 'calm')).toEqual([]);
  });

  it('a Normal run of 30 real minutes has between 10 and 25 events', () => {
    // The same 30 real minutes as the 30 tuned 60-second days: 2.5 game days of 12 minutes
    const stats = runShip({ events: true, difficulty: 'normal', seed: 1, days: (30 * 60) / DAY_SECONDS });
    const total = Object.values(stats.events).reduce((s, n) => s + n, 0);
    expect(total).toBeGreaterThanOrEqual(10);
    expect(total).toBeLessThanOrEqual(25);
  });

  it('is deterministic: the same seed gives the same run', () => {
    const run = () => runShip({ seed: 2, days: 3, events: true });
    expect(run()).toEqual(run());
  });
});
