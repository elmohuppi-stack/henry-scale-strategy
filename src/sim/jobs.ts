// Jobs for the crew (M5b): build a machine, repair a cable or breach, relocate a machine,
// bury a corpse in the sarcophagus, jettison a corpse through the airlock pump.
// A job has one or two stages. Stage 0 happens at `cell` (pick up, build, repair). Stage 1 happens at `to`
// (drop off) for carrying jobs. Work per stage is in real seconds at speed 1, faster with a skill.
// Numbers are placeholders.

import { cellKey, edgeCells } from './grid';
import { MACHINES } from './machines';
import type { Ship } from './ship';
import type { Corpse, CrewMember, CrewRoster } from './crew';

export type JobKind = 'build' | 'repair' | 'relocate' | 'bury' | 'jettison' | 'haul';

/** The nine skills (competency). Each starts at 0; a level of 30 is the soft maximum. */
export type Skill =
  | 'piloting' | 'dataProcessing' | 'research' | 'doctoring' | 'bioCulturing'
  | 'refinement' | 'gunnery' | 'construction' | 'repair';
export const SKILLS: Skill[] = [
  'piloting', 'dataProcessing', 'research', 'doctoring', 'bioCulturing',
  'refinement', 'gunnery', 'construction', 'repair',
];
export const SKILL_NAMES: Record<Skill, string> = {
  piloting: 'Piloting', dataProcessing: 'Data processing', research: 'Research', doctoring: 'Doctoring',
  bioCulturing: 'Bio-culturing', refinement: 'Refinement', gunnery: 'Gunnery', construction: 'Construction',
  repair: 'Repair',
};
export const JOB_NAMES: Record<JobKind, string> = {
  build: 'Build', repair: 'Repair', relocate: 'Relocate', bury: 'Bury', jettison: 'Jettison', haul: 'Haul ice',
};
/** Which skill a job trains and speeds up. Hauling and burial count as construction work. */
export const JOB_SKILL: Record<JobKind, Skill> = {
  build: 'construction', repair: 'repair', relocate: 'construction', bury: 'construction', jettison: 'construction',
  haul: 'construction',
};
/** Work per stage in real seconds at level 0 */
export const WORK_S: Record<JobKind, number> = { build: 6, repair: 4, relocate: 3, bury: 3, jettison: 3, haul: 3 };

/** Experience (work seconds) needed to go from level L to L+1: linear up to the soft maximum, exponential above. */
export const SOFT_MAX = 30;
export function xpToNext(level: number): number {
  if (level < SOFT_MAX) return 2 + 0.5 * level;
  return (2 + 0.5 * SOFT_MAX) * Math.pow(1.25, level - SOFT_MAX + 1);
}
/** Total experience needed to reach a level. */
export function xpForLevel(level: number): number {
  let xp = 0;
  for (let l = 0; l < level; l++) xp += xpToNext(l);
  return xp;
}
/** Level for a total amount of experience. */
export function skillLevel(xp: number): number {
  let level = 0;
  let left = xp;
  for (;;) {
    const need = xpToNext(level);
    if (left < need) return level;
    left -= need;
    level++;
  }
}
/** Speed factor of a job at a given experience: 1 at level 0, 2 at the soft maximum. */
export function skillSpeed(xp: number): number {
  return 1 + skillLevel(xp) / SOFT_MAX;
}

export interface Job {
  id: number;
  kind: JobKind;
  /** Stage 0 triangle: build spot, repair spot, or where the item lies */
  cell: string;
  /** Stage 1 triangle (drop-off) for carrying jobs; null otherwise */
  to: string | null;
  /** Machine type and facing for build and relocate jobs */
  machine?: string;
  facing?: number;
  /** Anchor of the machine to pick up (relocate) */
  from?: string;
  /** Corpse id for bury and jettison jobs */
  corpse?: number;
  /** Ice chunk id for haul jobs: the chunk is taken into the hangar when the job is done */
  chunk?: number;
  stage: 0 | 1;
  /** Work done in the current stage, real seconds */
  done: number;
  assignee: number | null;
}

/** Something the crew carries between the two stages of a carrying job. */
export type Carried =
  | { kind: 'machine'; type: string; facing: number; from: string }
  | { kind: 'corpse'; corpse: Corpse };

/** What a job completion may change: the ship's breaches and the powered machines. */
export interface JobWorld {
  breaches: string[];
  powered: Set<string>;
  /** Chunk ids whose haul job was finished this step; the sim takes their ice in */
  hauled?: number[];
}

export type NewJob = Omit<Job, 'id' | 'stage' | 'done' | 'assignee'>;

export function addJob(jobs: Job[], job: NewJob): Job {
  const id = Math.max(0, ...jobs.map((j) => j.id)) + 1;
  const full: Job = { ...job, id, stage: 0, done: 0, assignee: null };
  jobs.push(full);
  return full;
}

/** The triangle the job's current stage takes place on. */
export function jobTarget(j: Job): string {
  return j.stage === 0 ? j.cell : (j.to ?? j.cell);
}

/** Skill of the crew member needed for a job. */
export function jobSkill(j: Job): Skill {
  return JOB_SKILL[j.kind];
}

/** The triangle inside the hull for a breach edge. */
export function breachCell(ship: Ship, edge: string): string {
  const [a, b] = edgeCells(edge);
  return ship.floor.has(cellKey(...a)) ? cellKey(...a) : cellKey(...b);
}

/** Adds a repair job for every broken cable and every breach that has no job yet. */
export function addRepairJobs(ship: Ship, world: JobWorld, jobs: Job[]): void {
  const open = new Set(jobs.filter((j) => j.kind === 'repair').map((j) => j.cell));
  for (const k of ship.brokenCables) if (!open.has(k)) { addJob(jobs, { kind: 'repair', cell: k, to: null }); open.add(k); }
  for (const e of world.breaches) {
    const k = breachCell(ship, e);
    if (!open.has(k)) { addJob(jobs, { kind: 'repair', cell: k, to: null }); open.add(k); }
  }
}

/**
 * Adds a burial or jettison job for every corpse that has none: bury when the ship has a sarcophagus,
 * otherwise jettison when it has a pressure pump (airlock).
 */
export function addCorpseJobs(ship: Ship, corpses: Corpse[], jobs: Job[]): void {
  const sarc = [...ship.machines].find(([, t]) => t === 'sarkophag');
  const pump = [...ship.machines].find(([, t]) => t === 'schleuse');
  if (!sarc && !pump) return;
  const has = new Set(jobs.filter((j) => j.corpse !== undefined).map((j) => j.corpse));
  for (const c of corpses) {
    if (has.has(c.id)) continue;
    if (sarc) addJob(jobs, { kind: 'bury', cell: c.cell, to: sarc[0], corpse: c.id });
    else if (pump) addJob(jobs, { kind: 'jettison', cell: c.cell, to: pump[0], corpse: c.id });
    has.add(c.id);
  }
}

/**
 * Frees the jobs of a crew member who can no longer work. Progress is kept.
 * Unconscious: the first stages are free again, a second stage stays with the carrier (who wakes up later).
 * Dead: the carried item is already back on the ship (see dropCarried), so second stages are removed;
 * their first stages (bury, jettison) come back on their own for a new corpse job.
 */
export function releaseJobs(jobs: Job[], c: CrewMember, dead: boolean): void {
  for (let i = jobs.length - 1; i >= 0; i--) {
    const j = jobs[i];
    if (j.assignee !== c.id) continue;
    if (j.stage === 1) {
      if (dead) jobs.splice(i, 1);
      continue;
    }
    j.assignee = null;
  }
}

/**
 * Puts what a crew member carries back on the ship, where they stand (or at the pick-up place).
 * Used when the crew member dies with an item in hand.
 */
export function dropCarried(ship: Ship, corpses: Corpse[], c: CrewMember): void {
  const carried = c.carrying;
  if (!carried) return;
  if (carried.kind === 'corpse') {
    corpses.push({ ...carried.corpse, cell: c.cell });
  } else {
    if (!ship.placeMachine(c.cell, carried.type, carried.facing)) ship.placeMachine(carried.from, carried.type, carried.facing);
  }
  c.carrying = null;
}

/**
 * Finishes the current stage of a job the crew member has worked on. Returns true when the whole job is done
 * (and removed from the list), false when the job goes on (second stage) or waits.
 */
export function finishStage(ship: Ship, roster: CrewRoster, world: JobWorld, c: CrewMember, job: Job, notes: string[]): boolean {
  const remove = (): boolean => {
    roster.jobs.splice(roster.jobs.indexOf(job), 1);
    return true;
  };
  const fail = (text: string): boolean => {
    notes.push(text);
    return remove();
  };
  switch (job.kind) {
    case 'haul':
      (world.hauled ??= []).push(job.chunk ?? -1);
      return remove();
    case 'build': {
      if (ship.placeMachine(job.cell, job.machine!, job.facing ?? 0)) return remove();
      return fail(`Build of ${MACHINES[job.machine!]?.name ?? job.machine} failed: the spot is not free any more.`);
    }
    case 'repair': {
      if (ship.brokenCables.has(job.cell)) ship.setCableBroken(job.cell, false);
      world.breaches = world.breaches.filter((e) => breachCell(ship, e) !== job.cell);
      return remove();
    }
    case 'relocate': {
      if (job.stage === 0) {
        if (ship.machines.get(job.from!) !== job.machine) return fail('Relocation stopped: the machine is no longer there.');
        const facing = ship.facing.get(job.from!) ?? 0;
        ship.removeMachineAt(job.from!);
        c.carrying = { kind: 'machine', type: job.machine!, facing, from: job.from! };
        job.stage = 1;
        job.done = 0;
        return false;
      }
      if (!c.carrying || c.carrying.kind !== 'machine') return fail('Relocation stopped: nothing to place.');
      if (ship.placeMachine(job.to!, c.carrying.type, c.carrying.facing)) {
        c.carrying = null;
        return remove();
      }
      // The new spot is not free yet: wait with the machine in hand and try again
      job.done = WORK_S.relocate;
      notes.push(`Relocation waits: the spot for ${MACHINES[c.carrying.type]?.name ?? c.carrying.type} is not free.`);
      return false;
    }
    case 'bury':
    case 'jettison': {
      if (job.stage === 0) {
        const i = roster.corpses.findIndex((k) => k.id === job.corpse);
        if (i < 0) return fail('Corpse is gone.');
        const [corpse] = roster.corpses.splice(i, 1);
        c.carrying = { kind: 'corpse', corpse };
        job.stage = 1;
        job.done = 0;
        return false;
      }
      if (!c.carrying || c.carrying.kind !== 'corpse') return fail('Corpse lost on the way.');
      if (!world.powered.has(job.to!)) {
        // Without power the sarcophagus or pump does nothing: the crew waits with the corpse
        job.done = WORK_S[job.kind];
        notes.push(`${job.kind === 'bury' ? 'Sarcophagus' : 'Pressure pump'} has no power: the corpse waits.`);
        return false;
      }
      c.carrying = null;
      if (job.kind === 'bury') roster.stats.buried += 1;
      else roster.stats.jettisoned += 1;
      return remove();
    }
  }
}

/** Crew members' priorities per job kind: 0 = never, 4 = first. Default 2. */
export function defaultPriorities(): Record<JobKind, number> {
  return { build: 2, repair: 2, relocate: 2, bury: 2, jettison: 2, haul: 2 };
}
/** Experience per skill (work seconds), all 0 at the start. */
export function defaultSkills(): Record<Skill, number> {
  return Object.fromEntries(SKILLS.map((s) => [s, 0])) as Record<Skill, number>;
}

