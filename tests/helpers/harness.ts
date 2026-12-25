// Headless harness (SM6 spec p00 §4.4): runs the ship for many game days without rendering.
// Test helper only, not shipped. Ice chunks in reach are grabbed each step, as a player with the grab tool would.
import { createDefaultShip } from './exampleShip';
import { DAY_SECONDS } from '../../src/sim/constants';
import { createSim, DT, grabChunkAt, stepSim, type Report, type SimState } from '../../src/sim/world';
import { seeded } from '../../src/sim/rng';
import { isAlive, type CrewMember } from '../../src/sim/crew';
import type { Ship } from '../../src/sim/ship';
import type { Difficulty } from '../../src/sim/events';

export const HARNESS_DAYS_DEFAULT = 30;
/** How often the harness samples the stocks, in sim seconds (one game hour) */
export const HARNESS_SAMPLE_S = 2.5;

export interface RunOptions {
  ship?: Ship;
  days?: number;
  seed?: number;
  /** Grabs ice in reach each step, as a player would; on by default */
  grabIce?: boolean;
  /** Turns the event director on (SM6 phase 9); off by default */
  events?: boolean;
  difficulty?: Difficulty;
}

export interface RunStats {
  daysRun: number;
  deaths: { name: string; day: number; cause: string }[];
  minO2Stored: number;
  minWater: number;
  minFood: number;
  minAvgO2: number;
  /** Food left at the end, in days for the living crew */
  foodDays: number;
  /** Warnings shown at the end */
  warnings: string[];
  maxAvgCO2: number;
  /** Game hours (samples) in which the grid sheds load: demand above supply, before shedding (SM6 phase 12) */
  brownoutHours: number;
  /** Filled by the event director (later phase) */
  events: Record<string, number>;
  /** Log texts (filled from phase 1 on) */
  log: string[];
}

function causeOf(c: CrewMember): string {
  const worst = c.conditions.find((x) => x.severity >= 1);
  return worst ? worst.id : 'vital part lost';
}

function storedO2(sim: SimState): number {
  return Object.entries(sim.tanks)
    .filter(([a]) => sim.tankGas[a] === 'o2')
    .reduce((s, [, v]) => s + v, 0);
}

export function runShip(o: RunOptions = {}): RunStats {
  const ship = o.ship ?? createDefaultShip();
  const days = o.days ?? HARNESS_DAYS_DEFAULT;
  const sim = createSim(ship, seeded(o.seed ?? 1));
  if (o.events) sim.director.enabled = true;
  if (o.difficulty) sim.director.difficulty = o.difficulty;
  const stats: RunStats = {
    daysRun: 0, deaths: [], minO2Stored: Infinity, minWater: Infinity, minFood: Infinity,
    minAvgO2: Infinity, maxAvgCO2: -Infinity, foodDays: 0, warnings: [], brownoutHours: 0, events: {}, log: [],
  };
  const dead = new Set<number>();
  const steps = Math.round((days * DAY_SECONDS) / DT);
  const sampleEvery = Math.round(HARNESS_SAMPLE_S / DT);
  let rep: Report | null = null;
  for (let n = 0; n < steps; n++) {
    if (o.grabIce !== false) for (const c of [...sim.chunks]) grabChunkAt(sim, [c.x, c.y], 2);
    rep = stepSim(ship, sim, DT);
    for (const c of sim.crew) {
      if (isAlive(c) || dead.has(c.id)) continue;
      dead.add(c.id);
      stats.deaths.push({ name: c.name, day: rep.day, cause: causeOf(c) });
    }
    if (n % sampleEvery === 0) {
      stats.minO2Stored = Math.min(stats.minO2Stored, storedO2(sim));
      stats.minWater = Math.min(stats.minWater, rep.water);
      stats.minFood = Math.min(stats.minFood, rep.food);
      stats.minAvgO2 = Math.min(stats.minAvgO2, rep.avgO2);
      stats.maxAvgCO2 = Math.max(stats.maxAvgCO2, rep.avgCO2);
      if (rep.shedMW > 0) stats.brownoutHours += 1; // the grid sheds load this hour (SM6 phase 12 metric)
    }
  }
  if (rep) {
    stats.foodDays = rep.foodDays;
    stats.warnings = rep.warnings;
  }
  for (const h of sim.director.history) stats.events[h.id] = (stats.events[h.id] ?? 0) + 1;
  stats.log = sim.log.map((e) => `${e.sev}: ${e.text}`);
  stats.daysRun = Math.round(sim.time / DAY_SECONDS); // rounded: the clock sums 0.1 s steps and can fall just short
  return stats;
}
