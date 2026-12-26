// Jobs for the crew (M5b): build a machine, repair a cable or breach, relocate a machine,
// bury a corpse in the sarcophagus, jettison a corpse through the airlock pump.
// A job has one or two stages. Stage 0 happens at `cell` (pick up, build, repair). Stage 1 happens at `to`
// (drop off) for carrying jobs. Work per stage is in real seconds at speed 1, faster with a skill.
// Numbers are placeholders.

import { cellKey, edgeCells } from './grid';
import { roomName, writeLog } from './log';
import { stabilizeReactor } from './events';
import { spacePump } from './airlock';
import { MACHINES } from './machines';
import { CULTURE_START, RESEED_BIOMASS } from './constants';
import type { Ship } from './ship';
import { ALL_SLOTS, deleteItems, equip, ITEMS, RECOVER_TAGS, stockCount, wornUids, type ItemStore } from './items';
import type { Corpse, CrewMember, CrewRoster } from './crew';

export type JobKind = 'build' | 'repair' | 'relocate' | 'bury' | 'jettison' | 'haul' | 'maintain' | 'fix' | 'reseed' | 'rescue' | 'stabilize' | 'extinguish' | 'recover';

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
  maintain: 'Maintain', fix: 'Repair machine', reseed: 'Reseed', rescue: 'Rescue', stabilize: 'Stabilize reactor', extinguish: 'Extinguish',
  recover: 'Recover gear',
};
/** Which skill a job trains and speeds up. Hauling and burial count as construction work. */
export const JOB_SKILL: Record<JobKind, Skill | null> = {
  build: 'construction', repair: 'repair', relocate: 'construction', bury: 'construction', jettison: 'construction',
  haul: 'construction',
  maintain: 'repair', fix: 'repair', reseed: 'bioCulturing', rescue: 'doctoring', stabilize: 'repair', extinguish: 'repair',
  recover: null, // gear recovery has no skill
};
/** Work per stage in real seconds at level 0 */
export const WORK_S: Record<JobKind, number> = {
  build: 6, repair: 4, relocate: 3, bury: 3, jettison: 3, haul: 3, maintain: 4, fix: 6, reseed: 4, rescue: 1, stabilize: 4, extinguish: 1, recover: 3,
};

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
  /** A breach repair: the wall square it seals (the job's cell is the square the crew stands on) */
  target?: string;
  /** Machine type and facing for build and relocate jobs */
  machine?: string;
  facing?: number;
  /** Anchor of the machine to pick up (relocate) */
  from?: string;
  /** Crew member to rescue (rescue jobs, SM6 phase 5) */
  crewId?: number;
  /** Corpse id for bury and jettison jobs */
  corpse?: number;
  /** Ice chunk id for haul jobs: the chunk is taken into the hangar when the job is done */
  chunk?: number;
  stage: 0 | 1;
  /** Work done in the current stage, real seconds */
  done: number;
  assignee: number | null;
  /** Work per stage in real seconds, when not WORK_S[kind] (a repair of a wrecked machine) */
  work?: number;
}

/** Something the crew carries between the two stages of a carrying job. */
export type Carried =
  | { kind: 'machine'; type: string; facing: number; from: string; condition: number; culture?: number }
  | { kind: 'corpse'; corpse: Corpse }
  | { kind: 'crew'; id: number }
  /** Gear taken off a corpse, carried to a storage (equipment E3): the item uids and the corpse they came from */
  | { kind: 'items'; uids: number[]; corpse: number };

/** What a job completion may change: the ship's breaches and the powered machines. */
export interface JobWorld {
  breaches: string[];
  powered: Set<string>;
  /** Chunk ids whose haul job was finished this step; the sim takes their ice in */
  hauled?: number[];
  /** Biomass in the hangar (the sim's own value; a reseed takes it) */
  biomass?: number;
  /** Messages of finished upkeep and reseed jobs, logged by the sim (SM6 phase 3) */
  finished?: { title: string; text: string }[];
  /** Known breaches and cut cables (the sim's seen lists): a repair removes its own entry here (SM6 phase 1) */
  seenBreaches?: string[];
  seenCut?: string[];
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
export function jobSkill(j: Job): Skill | null {
  return JOB_SKILL[j.kind];
}

/**
 * Where a repair for a breach edge stands: a walkable square (its anchor), the floor square of the breach side if it
 * is walkable, otherwise a walkable square in the 3 × 3 around the wall square (triangle-tiles §3.8).
 */
export function breachCell(ship: Ship, edge: string): string {
  const [a, b] = edgeCells(edge);
  const floorCell = ship.floor.has(cellKey(...a)) ? a : b;
  const wallCell = floorCell === a ? b : a;
  if (ship.hasSquare(floorCell[0], floorCell[1])) return cellKey(floorCell[0], floorCell[1], 0);
  for (let di = -1; di <= 1; di++) {
    for (let dj = -1; dj <= 1; dj++) {
      if (ship.hasSquare(wallCell[0] + di, wallCell[1] + dj)) return cellKey(wallCell[0] + di, wallCell[1] + dj, 0);
    }
  }
  return cellKey(...floorCell);
}

/** Adds a repair job for every broken cable and every breach that has no job yet. */
export function addRepairJobs(ship: Ship, world: JobWorld, jobs: Job[]): void {
  const open = new Set(jobs.filter((j) => j.kind === 'repair').map((j) => j.cell));
  for (const k of ship.brokenCables) if (!open.has(k)) { addJob(jobs, { kind: 'repair', cell: k, to: null }); open.add(k); }
  for (const sq of world.breaches) {
    if (jobs.some((j) => j.kind === 'repair' && j.target === sq)) continue;
    addJob(jobs, { kind: 'repair', cell: breachCell(ship, ship.breachSide(sq)), to: null, target: sq });
  }
}

/**
 * Adds a burial or jettison job for every corpse that has none: bury when the ship has a sarcophagus,
 * otherwise jettison when it has a pressure pump (airlock).
 */
export function addCorpseJobs(ship: Ship, corpses: Corpse[], jobs: Job[], recovering: (corpse: Corpse) => boolean = () => false): void {
  const sarc = [...ship.machines].find(([, t]) => t === 'sarkophag');
  const pump = spacePump(ship);
  if (!sarc && !pump) return;
  // A corpse already in the airlock waits for its hull door: it gets no new job
  const pumpRoom = pump ? ship.roomAt(pump) : undefined;
  const has = new Set(jobs.filter((j) => j.corpse !== undefined).map((j) => j.corpse));
  for (const c of corpses) {
    if (has.has(c.id)) continue;
    // Gear on the corpse is taken back first (equipment E3)
    if (recovering(c)) continue;
    if (sarc) addJob(jobs, { kind: 'bury', cell: c.cell, to: sarc[0], corpse: c.id });
    else if (pump && !(pumpRoom && pumpRoom.cells.includes(c.cell))) addJob(jobs, { kind: 'jettison', cell: c.cell, to: pump, corpse: c.id });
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

/** Gives a moved machine its condition and culture back, once it stands again (SM6 phase 3). */
export function restoreMachine(ship: Ship, cell: string, m: { condition: number; culture?: number }): void {
  const at = ship.machineAt(cell);
  if (!at) return;
  ship.setCondition(at.anchor, m.condition);
  if (m.culture !== undefined) ship.setCulture(at.anchor, m.culture);
}

/**
 * Puts what a crew member carries back on the ship, where they stand (or at the pick-up place).
 * Used when the crew member dies with an item in hand.
 */
export function dropCarried(ship: Ship, corpses: Corpse[], c: CrewMember, store: ItemStore): void {
  const carried = c.carrying;
  if (!carried) return;
  if (carried.kind === 'items') {
    // The gear goes back on the corpse it came from; with no corpse left it is lost
    const corpse = corpses.find((k) => k.id === carried.corpse);
    for (const uid of carried.uids) {
      const def = store.items[uid] ? ITEMS[store.items[uid].def] : undefined;
      if (corpse && def) { corpse.equipment ??= {}; equip(corpse.equipment, def, uid); } else deleteItems(store, [uid]);
    }
  } else if (carried.kind === 'crew') {
    // The person carried is put down by the crew step (followVictims)
  } else if (carried.kind === 'corpse') {
    corpses.push({ ...carried.corpse, cell: c.cell });
  } else {
    let at = c.cell;
    if (!ship.placeMachine(at, carried.type, carried.facing)) {
      at = carried.from;
      ship.placeMachine(at, carried.type, carried.facing);
    }
    restoreMachine(ship, at, carried);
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
  const done = (title: string, text: string): boolean => {
    (world.finished ??= []).push({ title, text });
    return remove();
  };
  switch (job.kind) {
    case 'stabilize': {
      // Halves the rest of a reactor fluctuation (SM6 phase 9)
      if (stabilizeReactor(roster.director, job.cell)) {
        writeLog(roster, { cat: 'event', sev: 'info', title: 'Reactor stabilized', cell: job.cell, text: c.name + ' stabilized the reactor.' });
      }
      return remove();
    }
    case 'rescue':
      // Rescues are run by the crew step (SM6 phase 5)
      return remove();
    case 'extinguish':
      // Firefighting is run by the crew step (SM6 phase 10)
      return remove();
    case 'haul':
      (world.hauled ??= []).push(job.chunk ?? -1);
      return remove();
    case 'maintain':
    case 'fix': {
      const type = ship.machines.get(job.cell);
      if (!type) return fail(`${job.kind === 'fix' ? 'Repair' : 'Maintenance'} stopped: the machine is no longer there.`);
      ship.setCondition(job.cell, 1);
      const name = MACHINES[type].name;
      return job.kind === 'fix'
        ? done('Repaired', `${c.name} repaired the ${name}.`)
        : done('Maintained', `${c.name} maintained the ${name}.`);
    }
    case 'reseed': {
      const type = ship.machines.get(job.cell);
      if (!type) return fail('Reseeding stopped: the tank is no longer there.');
      const biomass = world.biomass ?? 0;
      if (biomass < RESEED_BIOMASS) {
        // Tries again after about a second of work
        job.done = WORK_S.reseed - 1;
        notes.push(`Reseed waits: not enough biomass (needs ${RESEED_BIOMASS}).`);
        return false;
      }
      world.biomass = biomass - RESEED_BIOMASS;
      ship.setCulture(job.cell, CULTURE_START);
      return done('Reseeded', `${c.name} reseeded the ${MACHINES[type].name}.`);
    }
    case 'build': {
      if (ship.placeMachine(job.cell, job.machine!, job.facing ?? 0)) return remove();
      return fail(`Build of ${MACHINES[job.machine!]?.name ?? job.machine} failed: the spot is not free any more.`);
    }
    case 'repair': {
      // Named here, with the crew member, and taken off the seen lists so the diff in recordChanges does not log it again
      const where = roomName(ship, job.cell);
      if (ship.brokenCables.has(job.cell)) {
        ship.setCableBroken(job.cell, false);
        world.seenCut = (world.seenCut ?? []).filter((k) => k !== job.cell);
        (world.finished ??= []).push({ title: 'Cable repaired', text: `${c.name} repaired a cable in the ${where}.` });
      }
      const sealed = job.target !== undefined ? world.breaches.filter((x) => x === job.target) : [];
      for (const e of sealed) {
        world.seenBreaches = (world.seenBreaches ?? []).filter((x) => x !== e);
        (world.finished ??= []).push({ title: 'Breach sealed', text: `${c.name} sealed the breach in the ${where}.` });
      }
      world.breaches = world.breaches.filter((e) => !sealed.includes(e));
      return remove();
    }
    case 'relocate': {
      if (job.stage === 0) {
        if (ship.machines.get(job.from!) !== job.machine) return fail('Relocation stopped: the machine is no longer there.');
        const facing = ship.facing.get(job.from!) ?? 0;
        const condition = ship.conditionOf(job.from!);
        const culture = ship.culture.get(job.from!);
        ship.removeMachineAt(job.from!);
        c.carrying = { kind: 'machine', type: job.machine!, facing, from: job.from!, condition, culture };
        job.stage = 1;
        job.done = 0;
        return false;
      }
      if (!c.carrying || c.carrying.kind !== 'machine') return fail('Relocation stopped: nothing to place.');
      if (ship.placeMachine(job.to!, c.carrying.type, c.carrying.facing)) {
        restoreMachine(ship, job.to!, c.carrying);
        c.carrying = null;
        return remove();
      }
      // The new spot is not free yet: wait with the machine in hand and try again
      job.done = WORK_S.relocate;
      notes.push(`Relocation waits: the spot for ${MACHINES[c.carrying.type]?.name ?? c.carrying.type} is not free.`);
      return false;
    }
    case 'recover': {
      // Equipment (E3): stage 0 takes the recoverable gear off the corpse; stage 1 stocks it in the storage
      if (job.stage === 0) {
        const corpse = roster.corpses.find((k) => k.id === job.corpse);
        if (!corpse) return fail('Gear recovery stopped: the corpse is gone.');
        const uids = wornUids(corpse.equipment ?? {}).filter((u) => (ITEMS[roster.items[u]?.def ?? '']?.tags ?? []).some((t) => RECOVER_TAGS.includes(t)));
        if (!uids.length) return remove();
        for (const k of ALL_SLOTS) if (corpse.equipment && uids.includes(corpse.equipment[k] ?? -1)) delete corpse.equipment[k];
        c.carrying = { kind: 'items', uids, corpse: corpse.id };
        job.stage = 1;
        job.done = 0;
        return false;
      }
      if (!c.carrying || c.carrying.kind !== 'items') return fail('Gear recovery stopped: nothing to stock.');
      const uids = c.carrying.uids;
      const spec = ship.machines.get(job.to!) ? MACHINES[ship.machines.get(job.to!)!]?.storage : undefined;
      const list = (roster.storage[job.to!] ??= []);
      if (!spec) { deleteItems(roster, uids); c.carrying = null; return fail('Gear recovery stopped: the storage is gone. The gear is lost.'); }
      if (stockCount(roster, list) + uids.length > spec.slots) {
        // Waits with the gear in hand until a slot frees
        job.done = WORK_S.recover;
        notes.push('Gear recovery waits: the storage is full.');
        return false;
      }
      list.push(...uids);
      c.carrying = null;
      (world.finished ??= []).push({ title: 'Gear recovered', text: `${c.name} recovered ${uids.length} item(s) from a body.` });
      return remove();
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
      const corpse = c.carrying.corpse;
      c.carrying = null;
      const lostGear = wornUids(corpse.equipment ?? {});
      if (lostGear.length) {
        deleteItems(roster, lostGear);
        writeLog(roster, { cat: 'system', sev: 'info', title: 'Gear lost', text: `${lostGear.length} item(s) were lost with ${corpse.name}'s body.` });
      }
      corpse.equipment = {};
      if (job.kind === 'bury') {
        roster.stats.buried += 1;
      } else {
        // Jettison: the corpse waits in the airlock until its hull door opens (SM6 phase 7)
        roster.corpses.push({ ...corpse, cell: c.cell });
      }
      return remove();
    }
  }
}

/** Crew members' priorities per job kind: 0 = never, 4 = first. Default 2. */
export function defaultPriorities(): Record<JobKind, number> {
  return { build: 2, repair: 2, relocate: 2, bury: 2, jettison: 2, haul: 2, maintain: 2, fix: 3, reseed: 3, rescue: 4, stabilize: 4, extinguish: 4, recover: 3 };
}
/** Experience per skill (work seconds), all 0 at the start. */
export function defaultSkills(): Record<Skill, number> {
  return Object.fromEntries(SKILLS.map((s) => [s, 0])) as Record<Skill, number>;
}

