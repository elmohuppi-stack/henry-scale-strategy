// Balance measurement (SM6 phase 12, spec §4.3): the untouched example ship with the event director on,
// 30 game days, seeds 1–20 per difficulty. Test helper only, not shipped. Run with `npm run balance`.
import type { Difficulty } from '../../src/sim/events';
import { runShip, type RunStats } from '../helpers/harness';

export const BALANCE_SEEDS = 20;
export const BALANCE_DAYS = 30;
export const DIFFICULTIES: Difficulty[] = ['calm', 'normal', 'hard'];

export interface BalanceRow {
  difficulty: Difficulty;
  /** Deaths per seed, in seed order */
  deaths: number[];
  meanDeaths: number;
  /** Seeds with no death */
  zeroDeathSeeds: number;
  /** Seeds with at most one death */
  upToOneSeeds: number;
  /** Seeds in which the stock of O2 in the tanks reached zero */
  o2OutSeeds: number;
  /** Events per run (mean) */
  meanEvents: number;
}

/** One difficulty over `seeds` seeds. */
export function balanceRow(difficulty: Difficulty, seeds = BALANCE_SEEDS, first = 1): BalanceRow {
  const runs: RunStats[] = [];
  for (let s = first; s < first + seeds; s++) {
    runs.push(runShip({ events: true, difficulty, seed: s, days: BALANCE_DAYS }));
  }
  const deaths = runs.map((r) => r.deaths.length);
  const events = runs.map((r) => Object.values(r.events).reduce((a, b) => a + b, 0));
  return {
    difficulty,
    deaths,
    meanDeaths: deaths.reduce((a, b) => a + b, 0) / deaths.length,
    zeroDeathSeeds: deaths.filter((d) => d === 0).length,
    upToOneSeeds: deaths.filter((d) => d <= 1).length,
    o2OutSeeds: runs.filter((r) => r.minO2Stored <= 0).length,
    meanEvents: events.reduce((a, b) => a + b, 0) / events.length,
  };
}

/** The spec's targets (§4.3) and whether this row meets them. */
export function targets(row: BalanceRow): { label: string; ok: boolean }[] {
  if (row.difficulty === 'calm') {
    return [
      { label: '0 deaths in at least 18 of 20 seeds', ok: row.zeroDeathSeeds >= 18 },
      { label: 'O₂ stock never 0 (no seed runs out)', ok: row.o2OutSeeds === 0 },
    ];
  }
  if (row.difficulty === 'normal') {
    return [
      { label: 'mean deaths at most 1.5', ok: row.meanDeaths <= 1.5 },
      { label: 'at least 12 of 20 seeds with 0 to 1 deaths', ok: row.upToOneSeeds >= 12 },
    ];
  }
  return [{ label: 'mean deaths at least 2 without input', ok: row.meanDeaths >= 2 }];
}

/** A plain-text table of the rows and their targets. */
export function balanceTable(rows: BalanceRow[]): string {
  const lines: string[] = [];
  lines.push('difficulty  mean deaths  0-death seeds  ≤1-death seeds  O₂-out seeds  mean events');
  for (const r of rows) {
    lines.push([
      r.difficulty.padEnd(10), r.meanDeaths.toFixed(2).padStart(11), String(r.zeroDeathSeeds).padStart(14),
      String(r.upToOneSeeds).padStart(15), String(r.o2OutSeeds).padStart(12), r.meanEvents.toFixed(1).padStart(12),
    ].join('  '));
    for (const t of targets(r)) lines.push(`    ${t.ok ? '✓' : '✗'} ${t.label}`);
  }
  lines.push(`deaths per seed: ${rows.map((r) => `${r.difficulty}: ${r.deaths.join(' ')}`).join(' | ')}`);
  return lines.join('\n');
}
