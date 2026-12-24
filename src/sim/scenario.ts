// Scenario (SM6 phase 11): a run has a goal and an end. "Survive" mode: reach the start of day 31 with crew alive
// (won), or lose every crew member (lost). "Build" mode is the free sandbox with no goal and no end.
// Rules: docs/SM6/p11-sandbox-scenario.md. Saved in the roster as `scenario`; older saves load as build mode.

import { DAY_SECONDS } from './constants';
import { isAlive, type CrewMember } from './crew';
import type { Difficulty } from './events';
import { writeLog } from './log';
import type { Report, SimState } from './world';
import type { Ship } from './ship';

/** The goal of a survive run, in game days (spec p11 §2) */
export const GOAL_DAYS = 30;

export type ScenarioMode = 'survive' | 'build';

export interface ScenarioDeath { name: string; day: number; cause: string }

export interface ScenarioStats {
  breachesSealed: number;
  firesOut: number;
  /** Lowest stocks seen during the run (Infinity until the first sample) */
  minO2Stored: number;
  minWater: number;
  minFood: number;
  deaths: ScenarioDeath[];
}

export interface ScenarioResult { kind: 'won' | 'lost'; day: number; t: number }

export interface ScenarioState {
  mode: ScenarioMode;
  goalDays: number;
  seed: number;
  difficulty: Difficulty;
  startedAt: number;
  result: ScenarioResult | null;
  /** True after "Keep playing" on a win */
  continued: boolean;
  stats: ScenarioStats;
}

/** A new scenario. Build mode has no goal and no end. */
export function freshScenario(mode: ScenarioMode, seed: number, difficulty: Difficulty): ScenarioState {
  return {
    mode, goalDays: GOAL_DAYS, seed, difficulty, startedAt: 0, result: null, continued: false,
    stats: { breachesSealed: 0, firesOut: 0, minO2Stored: Infinity, minWater: Infinity, minFood: Infinity, deaths: [] },
  };
}

/** Reads a saved scenario. Missing (older saves) or malformed: null, which is build mode. */
export function loadScenario(d: unknown): ScenarioState | null {
  if (!d || typeof d !== 'object') return null;
  const x = d as Partial<ScenarioState>;
  const s = x.stats ?? ({} as Partial<ScenarioStats>);
  const difficulty: Difficulty = x.difficulty === 'calm' || x.difficulty === 'hard' ? x.difficulty : 'normal';
  return {
    mode: x.mode === 'survive' ? 'survive' : 'build',
    goalDays: Number(x.goalDays ?? GOAL_DAYS),
    seed: Number(x.seed ?? 1),
    difficulty,
    startedAt: Number(x.startedAt ?? 0),
    result: x.result ? { kind: x.result.kind === 'won' ? 'won' : 'lost', day: Number(x.result.day), t: Number(x.result.t) } : null,
    continued: x.continued === true,
    stats: {
      breachesSealed: Number(s.breachesSealed ?? 0),
      firesOut: Number(s.firesOut ?? 0),
      minO2Stored: s.minO2Stored === undefined || s.minO2Stored === null ? Infinity : Number(s.minO2Stored),
      minWater: s.minWater === undefined || s.minWater === null ? Infinity : Number(s.minWater),
      minFood: s.minFood === undefined || s.minFood === null ? Infinity : Number(s.minFood),
      deaths: Array.isArray(s.deaths) ? s.deaths : [],
    },
  };
}

/** Whether the run is a survive run that is still going (no result yet). */
export function scenarioRunning(s: ScenarioState | null | undefined): boolean {
  return !!s && s.mode === 'survive' && s.result === null;
}

/** The cause of a death, as the summary shows it: the worst condition, or the lost vital part. */
function causeOf(c: CrewMember): string {
  const worst = c.conditions.find((x) => x.severity >= 1);
  return worst ? worst.id : 'vital part lost';
}

/** Samples the stocks, counts repaired breaches and put-out fires, records deaths, and checks the goal (loss first). */
export function scenarioStep(ship: Ship, sim: SimState, rep: Report, prevBreaches: number, hadFire: boolean): void {
  const s = ship.crewState?.scenario;
  if (!s || s.mode !== 'survive' || s.result) return;
  const st = s.stats;
  st.minO2Stored = Math.min(st.minO2Stored, rep.o2Stored);
  st.minWater = Math.min(st.minWater, rep.water);
  st.minFood = Math.min(st.minFood, rep.food);
  if (sim.breaches.length < prevBreaches) st.breachesSealed += prevBreaches - sim.breaches.length;
  if (hadFire && Object.keys(sim.fire).length === 0) st.firesOut += 1;
  for (const c of sim.crew) {
    if (isAlive(c) || st.deaths.some((d) => d.name === c.name)) continue;
    st.deaths.push({ name: c.name, day: rep.day, cause: causeOf(c) });
  }
  const alive = sim.crew.filter(isAlive).length;
  if (sim.crew.length && alive === 0) {
    s.result = { kind: 'lost', day: rep.day, t: sim.time };
    writeLog(sim, { cat: 'death', sev: 'danger', title: 'All crew lost', text: `The last of the crew died on day ${rep.day}.` });
    return;
  }
  if (sim.time >= s.goalDays * DAY_SECONDS) {
    s.result = { kind: 'won', day: s.goalDays + 1, t: sim.time };
    writeLog(sim, { cat: 'event', sev: 'info', title: 'Goal reached', text: `The ship held for ${s.goalDays} days. ${alive} of ${sim.crew.length} crew survived.` });
  }
}
