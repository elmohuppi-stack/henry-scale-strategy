// Machine condition and culture (SM6 phase 3). See docs/SM6/p03-machine-condition.md.
// Wear while machines run, maintenance and repair jobs, and the culture of algae tanks and hydroponic beds.
// Numbers are placeholders for trying things out.

import {
  ALGAE_CO2_LOW, BROKEN_AT, CULTURE_DIE_PER_DAY, CULTURE_REGROW_PER_DAY, CULTURE_STARVE_DAYS, CULTURE_VACUUM_PER_S,
  DAY_SECONDS, IDLE_WEAR_SHARE, MAINTAIN_AT, WRECKED_WORK_FACTOR,
} from './constants';
import { MACHINES, machineLoad } from './machines';
import { addJob, type Job, WORK_S } from './jobs';
import type { Ship } from './ship';
import type { SimState } from './world';
import { levelOf } from './air';
import { writeLog } from './log';

/** Jobs that keep a machine going: they belong to a machine (or tank) and are removed when it is gone. */
const UPKEEP_KINDS = ['maintain', 'fix', 'reseed'];
/** Machines whose culture can die */
export const LIVING = ['algentank', 'hydro'];
/** A breakdown of these is a danger, not a warning */
const DANGER_TYPES = ['reaktor', 'kuehler', 'luftpumpe', 'terminal'];

/**
 * Queues the upkeep jobs (step 3 of the step order):
 * a fix for a broken machine, a maintenance below MAINTAIN_AT, and a reseed for a living machine with no culture.
 * Jobs of machines that no longer exist are dropped unless a crew member holds them.
 */
export function addMaintenanceJobs(ship: Ship, jobs: Job[]): void {
  const machines = ship.machineList();
  const anchors = new Set(machines.map((m) => m.anchor));
  for (let i = jobs.length - 1; i >= 0; i--) {
    const j = jobs[i];
    if (UPKEEP_KINDS.includes(j.kind) && j.assignee === null && !anchors.has(j.cell)) jobs.splice(i, 1);
  }
  for (const m of machines) {
    const c = ship.conditionOf(m.anchor);
    const has = (kind: string): boolean => jobs.some((j) => j.kind === kind && j.cell === m.anchor);
    if (c <= BROKEN_AT) {
      if (!has('fix')) {
        // The repair replaces an unassigned maintenance of the same machine
        for (let i = jobs.length - 1; i >= 0; i--) {
          if (jobs[i].kind === 'maintain' && jobs[i].cell === m.anchor && jobs[i].assignee === null) jobs.splice(i, 1);
        }
        addJob(jobs, { kind: 'fix', cell: m.anchor, to: null, work: c === 0 ? WORK_S.fix * WRECKED_WORK_FACTOR : WORK_S.fix });
      }
    } else if (c < MAINTAIN_AT && !has('maintain') && !has('fix')) {
      addJob(jobs, { kind: 'maintain', cell: m.anchor, to: null });
    }
    if (LIVING.includes(m.type) && ship.cultureOf(m.anchor) <= 0 && !has('reseed')) {
      addJob(jobs, { kind: 'reseed', cell: m.anchor, to: null });
    }
  }
}

/**
 * A crew member is asked (Maintain or Reseed button) to work on a machine. Adds the same job the sim adds by itself,
 * unless one is already planned. Returns the reason it was refused, or null when it was queued.
 */
export function requestUpkeep(ship: Ship, jobs: Job[], anchor: string, kind: 'maintain' | 'reseed'): string | null {
  const type = ship.machines.get(anchor);
  if (!type) return 'There is no machine here.';
  if (kind === 'maintain') {
    if (jobs.some((j) => j.cell === anchor && (j.kind === 'maintain' || j.kind === 'fix'))) return 'Upkeep is already planned here.';
    addJob(jobs, { kind: 'maintain', cell: anchor, to: null });
    return null;
  }
  if (!LIVING.includes(type)) return 'Only algae tanks and hydroponic beds need reseeding.';
  if (jobs.some((j) => j.cell === anchor && j.kind === 'reseed')) return 'A reseed is already planned here.';
  addJob(jobs, { kind: 'reseed', cell: anchor, to: null });
  return null;
}

/** Wear (step 10): machines that run lose condition; standby machines lose a share of it. */
export function stepWear(ship: Ship, powered: Set<string>, dt: number): void {
  for (const m of ship.machineList()) {
    const t = MACHINES[m.type];
    if (!t.wear) continue;
    let share = 0;
    // Machines without a load (tanks, reactor) do not need power to wear
    if (m.state === 'aktiv' && (powered.has(m.anchor) || machineLoad(m.type, 'aktiv') === 0)) share = 1;
    else if (m.state === 'bereit' && powered.has(m.anchor)) share = IDLE_WEAR_SHARE;
    if (share === 0) continue;
    ship.setCondition(m.anchor, ship.conditionOf(m.anchor) - (t.wear * share * dt) / DAY_SECONDS);
  }
}

/**
 * Culture of algae tanks and hydroponic beds: starving (no light, no water, or for algae no CO2) for more than a day
 * kills it, a vacuum room kills it fast, and a healthy culture regrows to full in one day.
 */
export function stepCulture(ship: Ship, sim: SimState, powered: Set<string>, dt: number): void {
  for (const m of ship.machineList()) {
    if (!LIVING.includes(m.type)) continue;
    const room = ship.roomAt(m.anchor);
    const algae = m.type === 'algentank';
    const co2 = algae && room ? levelOf(sim, 'co2', room.anchor, room.cells.length) : Infinity;
    const vacuum = !!room && sim.vacuum.includes(room.anchor);
    const reason = !powered.has(m.anchor) ? 'no power for a day'
      : sim.water <= 0 ? 'no water'
        : algae && co2 < ALGAE_CO2_LOW ? 'no CO₂'
          : null;
    const starving = reason !== null;
    const starved = starving ? (sim.starve[m.anchor] ?? 0) + dt : 0;
    sim.starve[m.anchor] = starved;
    const before = ship.cultureOf(m.anchor);
    let c = before;
    if (starving && starved > CULTURE_STARVE_DAYS * DAY_SECONDS) c -= (CULTURE_DIE_PER_DAY * dt) / DAY_SECONDS;
    if (vacuum) c -= CULTURE_VACUUM_PER_S * dt;
    else if (!starving && c > 0 && c < 1) c += (CULTURE_REGROW_PER_DAY * dt) / DAY_SECONDS;
    ship.setCulture(m.anchor, c);
    if (before > 0 && ship.cultureOf(m.anchor) <= 0) {
      const why = vacuum ? 'vacuum' : reason ?? 'no water';
      writeLog(sim, {
        cat: 'damage', sev: 'danger', title: 'Culture lost', cell: m.anchor,
        text: `The culture in the ${MACHINES[m.type].name.toLowerCase()} died: ${why}. It must be reseeded.`,
      });
    }
  }
}

/** Logs breakdowns and maintenance due when a machine's condition crosses a threshold (see SimState.seenCond). */
export function recordCondition(ship: Ship, sim: SimState): void {
  const seen = sim.seenCond;
  for (const m of ship.machineList()) {
    const c = ship.conditionOf(m.anchor);
    const prev = seen[m.anchor] ?? 1;
    const name = MACHINES[m.type].name;
    if (prev > BROKEN_AT && c <= BROKEN_AT) {
      writeLog(sim, {
        cat: 'damage', sev: DANGER_TYPES.includes(m.type) ? 'danger' : 'warn', title: `${name} broke down`, cell: m.anchor,
        text: `${name} broke down and stopped. It needs a repair.`,
      });
    } else if (prev >= MAINTAIN_AT && c < MAINTAIN_AT && c > BROKEN_AT) {
      writeLog(sim, {
        cat: 'system', sev: 'info', title: 'Maintenance due', cell: m.anchor,
        text: `${name} needs maintenance (${Math.round(c * 100)} %).`,
      });
    }
    seen[m.anchor] = c;
  }
  for (const a of Object.keys(seen)) if (!ship.machines.has(a)) delete seen[a];
}
