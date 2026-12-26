// Crew: needs, conditions, consciousness, behaviour, jobs, death, corpses, fever (M5a–M5c).
// Rules: docs/Crew mechanics.md. Numbers are placeholders.
//
// Per step, each living crew member: breathes from their room, needs fall, conditions rise or fall,
// consciousness is checked, and then the current action runs or a new one is chosen.
// Needs are per game day; action times are in game time; walking speed is in triangle hops per real second;
// job work and skills are in real seconds.

import {
  BROKEN_AT, DAY_SECONDS, FOOD_PER_PERSON_DAY, O2_PER_PERSON_DAY, CO2_SUFFOCATE, O2_SAFE_MAX, O2_SUFFOCATE, RESP_QUOTIENT, WATER_PER_PERSON_DAY,
  LOW_PRESSURE_KPA, VACUUM_KPA, DECOMP_PER_S, DECOMP_RECOVER_PER_S, DECOMP_CONSCIOUSNESS, SUFFOCATION_PER_S,
  SUFFOCATION_RECOVER_PER_S, SUIT_START_MIN, SUIT_REFILL_PER_S,
  RESCUE_CARRY_SPEED, SUIT_RETURN_AT, SUIT_SLEEP_RANGE, EVA_SEAL_MIN, VACUUM_SHARE, VACUUM_SURFACE_PER_S, VACUUM_EYES_PER_S, VACUUM_LUNGS_PER_S,
} from './constants';
import {
  ALL_SLOTS, accepts, deleteItems, defOf, destroyWorn, equip, gearStats, airOfWorn, hasTag, isSituational, ITEMS, EVA_SET, RECOVER_TAGS,
  DRESS_S_DEFAULT, slotsOf, spawnItem, stockCount, unequip, wornUids, SECTIONS, surfaceParts,
  type Item, type ItemDef, type Section, type SlotKey,
} from './items';
import { MACHINES, type StorageSpec } from './machines';
import { badAir, breathable, drainTanks, levelAt, levelOf, type AirState } from './air';
import { avoidSet, burningNear, burningRooms, burnsAdjacent, EXTINGUISH_PER_S, FIRE_AVOID_I, squareFire } from './fire';
import { capacities, freshBody, healedEnough, healStep, immunity, injure, injured, PARTS, pain, type Body, vitalDestroyed } from './body';
import { partName } from '../ui/format';
import { canStep, findNearest, findPath, type Gulp, type Walkable } from './path';
import { requestAirlock, type AirlockState } from './airlock';
import type { DirectorState } from './events';
import { cellKey, edgeKey, parseCell, squareAnchor, squareCenter, squareNeighbors } from './grid';
import { heldAirlockDoors } from './airlock';
import type { Ship } from './ship';
import { roomName, writeLog, type LogEntry } from './log';
import {
  addJob, type Carried, defaultPriorities, defaultSkills, dropCarried, finishStage, type Job, type JobKind,
  jobSkill, jobTarget, releaseJobs, type Skill, skillSpeed, WORK_S, type JobWorld,
} from './jobs';
import { applyOrder, ORDER_NAMES, orderStand, orderWork } from './orders';

/** Crew members at the start of a new ship (one per bunk, up to this number) */
export const CREW_SIZE = 9;

const NAMES = [
  'Ada', 'Bruno', 'Clara', 'Dario', 'Elin', 'Farid', 'Greta', 'Hiro', 'Ilse', 'Jonas',
  'Kira', 'Lars', 'Mira', 'Nils', 'Olga', 'Pavel', 'Quinn', 'Rosa', 'Sven', 'Tala',
];

/** Seconds in one game hour */
const HOUR = DAY_SECONDS / 24;
/** Needs below this value make a crew member look for what they need */
export const NEED_LOW = 0.3;
/** Need losses per game day (a need of 1 lasts one day) */
const FOOD_FALL_PER_DAY = 1;
const WATER_FALL_PER_DAY = 2; // water runs out twice as fast as food and rest
const REST_FALL_PER_DAY = 1;
const REST_GAIN_BUNK_PER_DAY = 3;
const REST_GAIN_FLOOR_PER_DAY = 1.5;
/** Time for one meal in game hours (3× faster in crew quarters) */
const EAT_HOURS = 1;
/** Time for one drink in game minutes (3× faster in crew quarters) */
const DRINK_MINUTES = 15;
const QUARTERS_SPEED = 3;
/** Rest below which an awake crew member may pass out (sleep deprivation) */
const PASS_OUT_REST = 0.2;
/** Triangle hops per real second at full moving capacity (about 3 squares per second) */
const WALK_HOPS_PER_SEC = 6;
/** Seconds to wait before a failed walk is tried again */
const RETRY_S = 5;
/** Seconds an idle crew member waits before searching for a job again (a search costs path searches) */
const SEARCH_RETRY_S = 3;
const DECAY_STAGES = ['fresh', 'bloated', 'rotting', 'skeletal'];

/** Fever (M5c): caught on a contaminated triangle, stage severity rises untreated, falls in the sickbay */
const FEVER_START = 0.2;
/** Chance per real second to catch fever at 100 % contamination, before immunity */
const FEVER_CATCH_PER_S = 0.05;
const FEVER_RISE_PER_DAY = 0.5;
const FEVER_TREAT_PER_DAY = 0.8;
/** A crew member with at least this fever goes to the sickbay */
const FEVER_SEEK = 0.2;

/** Healing on a working med bed is this much faster (SM6 phase 4) */
export const MEDBED_HEAL_FACTOR = 3;
/** Pain lowers consciousness by this share at full pain */
const PAIN_CONSCIOUSNESS = 0.5;
/** From this pain on, work is slower by PAIN_WORK_FACTOR */
const PAIN_SLOW_AT = 0.5;
const PAIN_WORK_FACTOR = 0.7;

/** Genes (M5c). Metabolic overdrive doubles food, water and oxygen use. */
export const GENE_NAMES: Record<string, string> = { metabolic_overdrive: 'Metabolic overdrive' };
const OVERDRIVE = 2;

export type CrewState = 'awake' | 'asleep' | 'unconscious' | 'dead';
export type ConditionId = 'malnourished' | 'dehydrated' | 'suffocation' | 'poisoning' | 'sleepDeprived' | 'fever' | 'decompression';
export interface Condition { id: ConditionId; severity: number }

export type Action =
  | { kind: 'walk'; goal: 'bunk' | 'air' | 'sickbay'; target: string }
  | { kind: 'eat'; left: number }
  | { kind: 'drink'; left: number }
  | { kind: 'sleep'; bunk: string | null }
  | { kind: 'job'; jobId: number }
  | { kind: 'order'; id: string; done: number; need?: number }
  | { kind: 'dress'; storage: string; mode: 'don' | 'doff' | 'refill' | 'outfit'; queue: DressStep[]; done: number }
  | { kind: 'treat' };

export interface CrewMember {
  id: number;
  name: string;
  state: CrewState;
  /** Triangle the crew member stands on */
  cell: string;
  /** Bunk anchor triangle, or null if the crew member has none */
  bunk: string | null;
  /** Triangles still to walk through */
  path: string[];
  /** Hops made toward the next triangle */
  progress: number;
  action: Action | null;
  /** Needs from 0 (empty) to 1 (full) */
  food: number;
  water: number;
  rest: number;
  conditions: Condition[];
  body: Body;
  /** Seconds to wait before choosing a new action */
  cooldown: number;
  /** Seconds left before an idle crew member searches for a job again (not saved) */
  searchWait: number;
  /** Item in hand between the two stages of a carrying job */
  carrying: Carried | null;
  /** Priority per job kind: 0 = never, 4 = first */
  priority: Record<JobKind, number>;
  /** Experience per skill in work seconds (the level is derived from it) */
  skills: Record<Skill, number>;
  /** Physical traits (frail, sturdy) */
  traits: string[];
  /** Genes (see GENE_NAMES) */
  genes: string[];
  /** Equipment worn: the item uid in each slot (equipment framework E1) */
  equipment: Partial<Record<SlotKey, number>>;
  /** The everyday outfit set by the captain: the def wanted per slot, or 'none'. Missing = don't care (E3) */
  outfit: Partial<Record<SlotKey, string>>;
  /** Seconds until an idle crew member checks the outfit again (E3) */
  outfitWait?: number;
  /** The crew member carrying this one (rescue), or null */
  carriedBy: number | null;
}

export interface Corpse {
  id: number;
  /** Equipment the dead crew member wore, by slot (equipment E3) */
  equipment?: Partial<Record<SlotKey, number>>;
  name: string;
  /** Triangle where the crew member died */
  cell: string;
  /** Seconds since death */
  age: number;
}

/** The crew, corpses, jobs and contamination of a ship. Stored with the ship, so it is saved and kept across undo. */
import type { ScenarioState } from './scenario';

export interface CrewRoster {
  crew: CrewMember[];
  corpses: Corpse[];
  jobs: Job[];
  /** Contamination in percent per floor triangle */
  contamination: Record<string, number>;
  /** Counts of corpses buried and jettisoned */
  stats: { buried: number; jettisoned: number };
  /** The scenario (SM6 phase 11): survive or build; absent in older saves (build mode) */
  scenario?: ScenarioState | null;
  /** The ship log (SM6 phase 1); absent in older saves */
  log?: LogEntry[];
  /** Every item in the game, by uid (equipment framework E1) */
  items: Record<number, Item>;
  /** Item uids held in each storage machine, by anchor (equipment framework E1; replaces the suit lockers) */
  storage: Record<string, number[]>;
  /** The event director (SM6 phase 9); absent in older saves */
  director?: DirectorState;
  /** Fire: intensity per burning triangle, and the time each scorch mark was made (SM6 phase 10) */
  fire?: Record<string, number>;
  scorch?: Record<string, number>;
}

/** Everything a crew step reads and changes: the roster and the parts of the simulation it uses. */
export interface CrewWorld extends CrewRoster, JobWorld, AirState {
  /** Game time in seconds, for the log */
  time?: number;
  logRev?: number;
  food: number;
  water: number;
  wastewater: number;
  rng: () => number;
  /** Airlock cycles by room anchor (SM6 phase 7); not saved */
  airlocks?: Record<string, AirlockState>;
  /** Items whose seal is leaking and was logged (equipment E2; not saved) */
  leaking?: number[];
  /** Storage machine type by anchor, as of the last step: names the machine when it is removed (not saved) */
  storageKind?: Record<string, string>;
  /** Last seen health per crew member and part, to log losses (SM6 phase 4; not saved) */
  seenHealth?: Record<number, Record<string, number>>;
  /** Crew members with an injury, and those being treated for one (SM6 phase 4; not saved) */
  hurt?: number[];
  treating?: number[];
  /** Notes about what went wrong (failed builds, waiting relocations); cleared every step by the simulation */
  notes: string[];
}

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const perDay = (perDayRate: number, dt: number): number => (perDayRate * dt) / DAY_SECONDS;

/** Decay stage of a corpse (0 = fresh … 3 = skeletal), one stage per game day. */
export function decayStage(ageSeconds: number): number {
  return Math.min(DECAY_STAGES.length - 1, Math.floor(ageSeconds / DAY_SECONDS));
}
export function decayName(ageSeconds: number): string {
  return DECAY_STAGES[decayStage(ageSeconds)];
}

export function newMember(id: number, name: string, cell: string, bunk: string | null): CrewMember {
  return {
    id, name, state: 'awake', cell, bunk, path: [], progress: 0, action: null,
    food: 1, water: 1, rest: 1, conditions: [], body: freshBody(), cooldown: 0, searchWait: 0,
    carrying: null, priority: defaultPriorities(), skills: defaultSkills(), traits: [], genes: [], equipment: {}, outfit: {}, carriedBy: null,
  };
}

/** A new crew on the ship's bunks (one per bunk, up to CREW_SIZE). Names are drawn with rng. */
export function spawnCrew(ship: Ship, rng: () => number): CrewRoster {
  const bunks = [...ship.machines].filter(([, t]) => t === 'koje').map(([a]) => a).sort();
  const names = [...NAMES];
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  const crew = bunks.slice(0, CREW_SIZE).map((bunk, i) => newMember(i + 1, names[i], bunk, bunk));
  return { crew, corpses: [], jobs: [], contamination: {}, stats: { buried: 0, jettisoned: 0 }, log: [], items: {}, storage: {} };
}

export function condition(c: CrewMember, id: ConditionId): number {
  return c.conditions.find((x) => x.id === id)?.severity ?? 0;
}

function setCondition(c: CrewMember, id: ConditionId, severity: number): void {
  const s = clamp01(severity);
  const rest = c.conditions.filter((x) => x.id !== id);
  // Only a condition at exactly zero is gone: per-step changes are tiny
  if (s > 0) rest.push({ id, severity: s });
  c.conditions = rest;
}

/** Saves from before the oxygen overhaul: the condition hypoxia is now suffocation. */
export function migrateConditions(list: { id: string; severity: number }[] | undefined): Condition[] {
  return (list ?? []).map((x) => (x.id === 'hypoxia' ? { ...x, id: 'suffocation' } : x)) as Condition[];
}

export function isAlive(c: CrewMember): boolean {
  return c.state !== 'dead';
}

/** Index of the edge between two neighboring triangles, or null. */
/** The square side shared by two neighboring squares (anchors), or null when they are not neighbors. */
function edgeBetween(a: string, b: string): string | null {
  const [i, j] = parseCell(squareAnchor(a));
  const target = squareAnchor(b);
  const nb = squareNeighbors(i, j);
  for (let d = 0; d < 4; d++) {
    if (cellKey(nb[d][0], nb[d][1], 0) === target) return edgeKey(i, j, d, 2);
  }
  return null;
}

/** Triangles of the sickbays with a powered med bed (fever is treated there). */
export function sickbayCells(ship: Ship, powered: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const room of ship.rooms()) {
    if (room.type !== 'Sickbay') continue;
    if (!room.machines.some((a) => ship.machines.get(a) === 'med' && powered.has(a))) continue;
    for (const k of room.cells) out.add(k);
  }
  return out;
}

/**
 * One simulation step for all crew members and corpses. Mutates the roster, air and stocks.
 * Returns the gulps made when crew passed pressure-closed doors; the air step applies them (applyGulps).
 */
export function stepCrew(ship: Ship, sim: CrewWorld, dt: number, closedDoors: Set<string>): Gulp[] {
  const gulps: Gulp[] = [];
  const unsafe = unsafeCells(ship, sim);
  const walk: Walkable = {
    closedDoors, occ: ship.derive().occ, unsafe, gulps, held: heldAirlockDoors(ship, sim), avoid: avoidSet(sim),
    airlock: ship.outlines().airlockDoors, passAirlock: true, onAirlock: (edge) => requestAirlock(ship, sim, edge),
  };
  const sick = sickbayCells(ship, sim.powered);
  storageStep(ship, sim, dt);
  addRescueJobs(ship, sim, unsafe);
  addRecoverJobs(ship, sim);
  for (const c of sim.crew) {
    if (!isAlive(c)) continue;
    const g = gearStats(c.equipment, sim.items);
    const cw: Walkable = {
      ...walk, suited: g.fullySealed && g.airItem !== null && g.air > 0, walkFactor: g.walk, workFactor: g.work,
    };
    const stages = STAGES.map((id) => condition(c, id));
    breathe(ship, sim, c, dt);
    needsAndConditions(ship, c, sim, dt, sick);
    wearStep(sim, c, dt);
    c.outfitWait = Math.max(0, (c.outfitWait ?? 0) - dt);
    bodyChanges(sim, c);
    stageChanges(sim, c, stages);
    if (!isAlive(c)) { die(ship, sim, c); continue; }
    const before = c.state;
    consciousness(sim, c, dt);
    if (c.state !== 'unconscious' && unsafe.has(c.cell) && !cw.suited) {
      // Unsuited in unsafe air: wake up and leave, dropping the current action (see decide)
      if (c.state === 'asleep') c.state = 'awake';
      if (c.action !== null && !(c.action.kind === 'walk' && c.action.goal === 'air')) {
        releaseJobs(sim.jobs, c, false);
        c.action = null;
        c.path = [];
        c.progress = 0;
        c.cooldown = 0;
      }
    }
    // Suit air running low: stop work and go to a storage that refills it, if one can be reached (SM6 phase 6)
    if (c.state !== 'unconscious' && (c.action?.kind === 'job' || c.action?.kind === 'order') && lowAir(c, KITS[0], sim)
      && findKitStorage(ship, sim, c, cw, KITS[0], 'refill') !== null) {
      writeLog(sim, { cat: 'crew', sev: 'warn', title: `${c.name}'s suit low`, cell: c.cell, crew: c.id, text: `${c.name}'s suit is low on air: returning to a locker.` });
      releaseJobs(sim.jobs, c, false);
      c.action = null;
      c.path = [];
      c.progress = 0;
      c.cooldown = 0;
    }
    runAction(ship, sim, c, dt, cw, sick);
    stateChanges(ship, sim, c, before);
  }
  followVictims(sim);
  // A corpse in a vacuum room does not decay
  for (const corpse of sim.corpses) if (!inVacuum(ship, sim, corpse.cell)) corpse.age += dt;
  return gulps;
}

// ---------- Rescue (SM6 phase 5, rule 4.6) ----------

/** A rescue job for each unconscious crew member who is in danger, or hurt while a med bed exists. */
function addRescueJobs(ship: Ship, sim: CrewWorld, unsafe: Set<string>): void {
  const beds = sickbayCells(ship, sim.powered);
  for (const v of sim.crew) {
    if (v.state !== 'unconscious' || v.carriedBy !== null) continue;
    if (sim.jobs.some((j) => j.kind === 'rescue' && j.crewId === v.id)) continue;
    const danger = unsafe.has(v.cell) || badAir(ship, sim, v.cell, condition(v, 'poisoning') > 0) || burnsAdjacent(sim, v.cell);
    if (danger || (injured(v.body) && beds.size > 0)) {
      addJob(sim.jobs, { kind: 'rescue', cell: v.cell, to: null, crewId: v.id });
    }
  }
}

/** Where a rescued person is taken: a med bed if they are hurt or decompressed, else breathable safe air. */
/** A drop cell for someone who needs no bed is at least this many squares from unsafe air (SM6 phase 5). */
const DROP_CLEAR_SQUARES = 3;
function clearOfUnsafe(k: string, unsafe: Set<string>): boolean {
  const [x, y] = squareCenter(k);
  for (const u of unsafe) {
    const [ux, uy] = squareCenter(u);
    if (Math.hypot(x - ux, y - uy) < DROP_CLEAR_SQUARES) return false;
  }
  return true;
}

function chooseDropCell(ship: Ship, sim: CrewWorld, v: CrewMember, c: CrewMember, walk: Walkable): string | null {
  const unsafe = walk.unsafe ?? new Set<string>();
  const beds = sickbayCells(ship, sim.powered);
  const needBed = injured(v.body) || condition(v, 'decompression') > 0;
  const ok = (k: string): boolean => !unsafe.has(k) && !walk.occ.has(k)
    && (needBed ? beds.has(k) : breathable(ship, sim, k) && clearOfUnsafe(k, unsafe));
  if (ok(c.cell)) return c.cell;
  const p = findNearest(ship, c.cell, ok, walk);
  if (!p) return null;
  return p.length ? p[p.length - 1] : c.cell;
}

function removeJob(sim: CrewWorld, job: Job): void {
  const i = sim.jobs.indexOf(job);
  if (i >= 0) sim.jobs.splice(i, 1);
}

/** A crew member on a burning triangle, or in a burning room without a firefighting job, walks to a room without fire (SM6 phase 10). */
function fleeFire(ship: Ship, sim: CrewWorld, c: CrewMember, walk: Walkable): boolean {
  const here = squareFire(sim.fire, c.cell);
  const burn = burningRooms(ship, sim);
  const room = ship.roomAt(c.cell)?.anchor;
  const firefighting = sim.jobs.some((j) => j.kind === 'extinguish' && j.assignee === c.id);
  if (!(here > 0 || (room !== undefined && burn.has(room) && !firefighting))) return false;
  const p = findNearest(ship, c.cell, (k) => !(squareFire(sim.fire, k) > 0) && !burn.has(ship.roomAt(k)?.anchor ?? ''), walk);
  if (p && p.length) {
    releaseJobs(sim.jobs, c, false);
    c.path = p;
    c.action = { kind: 'walk', goal: 'air', target: p[p.length - 1] };
  } else {
    c.cooldown = FLEE_RETRY_S;
  }
  return true;
}

/** One step of an extinguish job: stand within reach of burning triangles in the room, and put them out (SM6 phase 10). */
function extinguishStep(ship: Ship, sim: CrewWorld, c: CrewMember, job: Job, dt: number, walk: Walkable): void {
  const room = job.cell;
  job.assignee = c.id;
  const reach = (k: string): boolean => squareFire(sim.fire, k) <= FIRE_AVOID_I
    && ship.roomAt(k)?.anchor === room && burningNear(sim, k, room, ship).length > 0;
  if (!reach(c.cell)) {
    const p = findNearest(ship, c.cell, reach, walk);
    if (!p || !p.length) { releaseJobs(sim.jobs, c, false); c.action = null; c.cooldown = RETRY_S; return; }
    const r = walkTo(ship, c, p[p.length - 1], dt, walk);
    if (r === 'blocked') { releaseJobs(sim.jobs, c, false); c.action = null; c.cooldown = RETRY_S; }
    return;
  }
  c.skills.repair += dt;
  const per = EXTINGUISH_PER_S * skillSpeed(c.skills.repair) * dt;
  const fire: Record<string, number> = sim.fire ?? (sim.fire = {});
  const scorch: Record<string, number> = sim.scorch ?? (sim.scorch = {});
  for (const b of burningNear(sim, c.cell, room, ship)) {
    const I = (fire[b] ?? 0) - per;
    if (I <= 0) { delete fire[b]; scorch[b] = sim.time ?? 0; } else fire[b] = I;
  }
}

/** One step of a rescue job: walk to the victim, pick them up (1 s), carry them to the drop cell, put them down. */
function rescueStep(ship: Ship, sim: CrewWorld, c: CrewMember, job: Job, dt: number, walk: Walkable): void {
  const v = sim.crew.find((x) => x.id === job.crewId);
  if (!v || !isAlive(v) || (job.stage === 0 && (v.state !== 'unconscious' || v.carriedBy !== null))) {
    removeJob(sim, job);
    c.action = null;
    return;
  }
  job.assignee = c.id;
  const r = walkTo(ship, c, job.stage === 0 ? v.cell : (job.to ?? c.cell), dt, walk);
  if (r === 'blocked') {
    if (job.stage === 0) job.assignee = null;
    c.action = null;
    c.cooldown = RETRY_S;
    return;
  }
  if (r !== 'arrived') return;
  job.done += dt * skillSpeed(c.skills.doctoring) * painSpeed(c.body);
  c.skills.doctoring += dt;
  if (job.done < WORK_S.rescue) return;
  if (job.stage === 0) {
    const to = chooseDropCell(ship, sim, v, c, walk);
    if (to === null) {
      job.done = 0;
      c.action = null;
      c.cooldown = RETRY_S;
      return;
    }
    v.carriedBy = c.id;
    c.carrying = { kind: 'crew', id: v.id };
    job.stage = 1;
    job.to = to;
    job.done = 0;
    writeLog(sim, { cat: 'crew', sev: 'info', title: 'Rescue', cell: v.cell, crew: v.id, text: c.name + ' picked up ' + v.name + '.' });
    return;
  }
  v.cell = job.to ?? c.cell;
  v.carriedBy = null;
  c.carrying = null;
  c.action = null;
  c.path = [];
  c.progress = 0;
  removeJob(sim, job);
  writeLog(sim, { cat: 'crew', sev: 'info', title: 'Rescued', cell: v.cell, crew: v.id, text: c.name + ' brought ' + v.name + ' to safety.' });
}

/**
 * A carried person moves with the rescuer. If the rescuer or the person can no longer go on (unconscious, dead,
 * or awake again), the person is put down where the rescuer is and the job goes back to its first stage.
 */
function followVictims(sim: CrewWorld): void {
  for (const v of sim.crew) {
    if (v.carriedBy === null) continue;
    const r = sim.crew.find((x) => x.id === v.carriedBy);
    const carrying = r !== undefined && r.carrying?.kind === 'crew' && r.carrying.id === v.id;
    if (r && carrying && isAlive(r) && r.state !== 'unconscious' && v.state === 'unconscious') {
      v.cell = r.cell;
      continue;
    }
    if (r && carrying) {
      r.carrying = null;
      const job = sim.jobs.find((j) => j.kind === 'rescue' && j.crewId === v.id);
      if (job && job.stage === 1) {
        job.stage = 0;
        job.done = 0;
        job.to = null;
        job.assignee = null;
      }
    }
    v.carriedBy = null;
  }
}

// ---------- Vacuum, EVA sets and storage (SM6 phases 5 and 6; equipment framework E1–E3) ----------
const FLEE_RETRY_S = 0.5;
/** Seconds between two checks of an idle crew member's everyday outfit (plan §3) */
export const OUTFIT_CHECK_S = 5;

/** Is the crew member suited: every section sealed, and breathing from the gear (the path rules and the map) */
export function isSuited(c: CrewMember, items: Record<number, Item>): boolean {
  const g = gearStats(c.equipment, items);
  return g.fullySealed && g.airItem !== null && g.air > 0;
}

/** How bad the air is at a triangle: 0 = safe, 1 = vacuum. 0 outside the ship. */
export function vacuumSeverity(ship: Ship, sim: AirState, cell: string): number {
  if (!ship.roomAt(cell)) return 0;
  const p = levelAt(ship, sim, cell, 'o2') + levelAt(ship, sim, cell, 'co2');
  return clamp01((LOW_PRESSURE_KPA - p) / (LOW_PRESSURE_KPA - VACUUM_KPA));
}

/** Triangles of the rooms whose total pressure is below LOW_PRESSURE_KPA (unsafe air). */
export function unsafeCells(ship: Ship, sim: AirState): Set<string> {
  const out = new Set<string>();
  for (const room of ship.rooms()) {
    const p = levelOf(sim, 'o2', room.anchor, room.cells.length) + levelOf(sim, 'co2', room.anchor, room.cells.length);
    if (p < LOW_PRESSURE_KPA) for (const k of room.cells) out.add(k);
  }
  return out;
}

/** Is the room at a triangle in vacuum (total pressure below VACUUM_KPA)? */
export function inVacuum(ship: Ship, sim: AirState, cell: string): boolean {
  const room = ship.roomAt(cell);
  if (!room) return false;
  return levelOf(sim, 'o2', room.anchor, room.cells.length) + levelOf(sim, 'co2', room.anchor, room.cells.length) < VACUUM_KPA;
}

// ---------- Kits (plan §4.8) ----------

/**
 * A situational kit: put on by the crew member themselves when the work needs it. The vacuum kit is the EVA set
 * (one piece with its tag in each section).
 */
export interface Kit {
  id: string;
  name: string;
  /** Items to use: the tag they carry */
  tag: string;
  sections: readonly Section[];
  /** Whether the job or order at `target` needs the kit. `unsafe` is the set of triangles in unsafe air. */
  needed: (ship: Ship, sim: CrewWorld, c: CrewMember, target: string, unsafe: Set<string>) => boolean;
  /** Share of full air an air item must have to start (SUIT_START_MIN) */
  minAir?: number;
  /** Share of full air below which the wearer goes to refill (SUIT_RETURN_AT) */
  returnAt?: number;
}

export const KITS: Kit[] = [{
  id: 'vacuum', name: 'EVA set', tag: 'eva', sections: SECTIONS,
  needed: (_ship, _sim, _c, target, unsafe) => unsafe.has(target),
  minAir: SUIT_START_MIN, returnAt: SUIT_RETURN_AT,
}];

/** One step of a dress action: take the item off (to the storage) or put it on (from the storage) */
export interface DressStep {
  uid: number;
  on: boolean;
  /** Taken off for a kit: it waits in storage for the crew member, and goes back on afterwards */
  held?: boolean;
}

/** Does the crew member wear any piece of this kit? */
function wearsKit(c: CrewMember, kit: Kit, sim: CrewWorld): boolean {
  return wornUids(c.equipment).some((u) => hasTag(defOf(sim, u), kit.tag));
}

/** The crew member wears the kit ready: every section sealed, and (if the kit needs air) enough air to start */
function kitReady(c: CrewMember, kit: Kit, sim: CrewWorld): boolean {
  const g = gearStats(c.equipment, sim.items);
  if (!kit.sections.every((s) => g.sealed[s])) return false;
  if (kit.minAir === undefined) return true;
  return g.airItem !== null && g.air >= kit.minAir * g.airMax;
}

/** Sections the kit must be put on for: not sealed, or the air piece is too low to start with */
function missingSections(c: CrewMember, kit: Kit, sim: CrewWorld): Section[] {
  const g = gearStats(c.equipment, sim.items);
  const out = kit.sections.filter((s) => !g.sealed[s]);
  if (kit.minAir !== undefined) {
    const air = airOfWorn(c.equipment, sim.items);
    // Only the torso piece carries air in this framework
    if ((!air || air.air < kit.minAir * air.max) && kit.sections.includes('torso') && !out.includes('torso')) out.push('torso');
  }
  return out;
}

/** The best piece of the kit for a section in a storage list: sealing, with the air the kit needs, not held */
function bestPiece(sim: CrewWorld, list: number[], kit: Kit, s: Section, minAir: number): number | undefined {
  let best: number | undefined;
  let bestScore = -1;
  for (const u of list) {
    const it = sim.items[u];
    const def = it ? ITEMS[it.def] : undefined;
    if (!it || !def || !hasTag(def, kit.tag) || !def.covers.includes(s) || it.heldFor !== undefined) continue;
    if (def.seals && it.condition < EVA_SEAL_MIN) continue;
    if (def.air !== undefined && (it.air ?? 0) < minAir * def.air) continue;
    const score = it.condition + 0.001 * (it.air ?? 0);
    if (score > bestScore) { bestScore = score; best = u; }
  }
  return best;
}

/**
 * The steps that put the picked items on: each one first takes off what occupies its slots. What is taken off is
 * held for the crew member when `heldOf` says so (everyday clothes), or simply stocked (kit pieces).
 */
function dressQueue(c: CrewMember, sim: CrewWorld, picks: number[], heldOf: (def: ItemDef) => boolean): DressStep[] {
  const queue: DressStep[] = [];
  const offd = new Set<number>();
  for (const uid of picks) {
    const def = ITEMS[sim.items[uid].def];
    for (const key of slotsOf(def)) {
      const occ = c.equipment[key];
      if (occ === undefined || occ === uid || offd.has(occ)) continue;
      offd.add(occ);
      const odef = defOf(sim, occ);
      queue.push({ uid: occ, on: false, held: odef !== undefined && heldOf(odef) });
    }
    queue.push({ uid, on: true });
  }
  return queue;
}

/** Storage machines (powered or not) whose spec passes `ok`, nearest first */
function storagesNear(ship: Ship, sim: CrewWorld, c: CrewMember, ok: (a: string) => boolean): string[] {
  const [cx, cy] = squareCenter(c.cell);
  return Object.keys(sim.storage)
    .filter((a) => storageSpec(ship, a) !== null && sim.powered.has(a) && ok(a))
    .map((a) => {
      const [x, y] = squareCenter(a);
      return { a, d: Math.hypot(x - cx, y - cy) };
    })
    .sort((p, q) => p.d - q.d)
    .map((p) => p.a);
}

/** The first of the candidates (in order) that the crew member can walk to; tries a few only (path searches cost) */
function reachableFirst(ship: Ship, c: CrewMember, walk: Walkable, cands: string[], limit = 3): string | null {
  for (const a of cands.slice(0, limit)) if (findPath(ship, c.cell, a, walk) !== null) return a;
  return null;
}

function storageSpec(ship: Ship, a: string): StorageSpec | null {
  const t = ship.machines.get(a);
  return t ? MACHINES[t]?.storage ?? null : null;
}

function hasRoom(ship: Ship, sim: CrewWorld, a: string): boolean {
  const spec = storageSpec(ship, a);
  return spec !== null && stockCount(sim, sim.storage[a] ?? []) < spec.slots;
}

/** The kind of dress action: put the kit on ('don'), take it off ('doff'), refill its air ('refill') or change an everyday outfit */
type DressMode = 'don' | 'doff' | 'refill' | 'outfit';

/** Whether a kit is needed for this crew member now, and which dress action follows (null: none). */
function kitMode(ship: Ship, sim: CrewWorld, c: CrewMember, walk: Walkable, kit: Kit): DressMode | null {
  const unsafe = walk.unsafe ?? new Set<string>();
  const jobOutside = sim.jobs.some((j) => j.assignee === null && prio(c, j.kind) > 0 && kit.needed(ship, sim, c, jobTarget(j), unsafe));
  const orderOutside = [...ship.orders.values()].some((o) => {
    const s = orderStand(ship, o);
    return s !== null && kit.needed(ship, sim, c, s, unsafe);
  });
  const outside = jobOutside || orderOutside;
  if (!wearsKit(c, kit, sim)) return outside ? 'don' : null;
  const holding = sim.jobs.some((j) => j.assignee === c.id);
  if (lowAir(c, kit, sim)) return 'refill';
  if (outside) return kitReady(c, kit, sim) ? null : 'don';
  if (!holding && !unsafe.has(c.cell)) return 'doff';
  return null;
}

/** The worn air is below the kit's return share */
function lowAir(c: CrewMember, kit: Kit, sim: CrewWorld): boolean {
  const air = airOfWorn(c.equipment, sim.items);
  return air !== null && kit.returnAt !== undefined && air.air < kit.returnAt * air.max;
}

/** Where a kit action happens, and its steps: the nearest storage that holds all the missing pieces, or refills, or takes the kit off. */
function findKitStorage(ship: Ship, sim: CrewWorld, c: CrewMember, walk: Walkable, kit: Kit, mode: DressMode): { storage: string; queue: DressStep[] } | null {
  if (mode === 'refill') {
    const a = reachableFirst(ship, c, walk, storagesNear(ship, sim, c, (x) => storageSpec(ship, x)?.refillsAir === true));
    return a === null ? null : { storage: a, queue: [] };
  }
  if (mode === 'don') {
    const missing = missingSections(c, kit, sim);
    if (!missing.length) return null;
    const minAir = kit.minAir ?? 0;
    for (const a of storagesNear(ship, sim, c, (x) => storageSpec(ship, x)?.accepts !== undefined)) {
      const list = sim.storage[a] ?? [];
      const picks: number[] = [];
      let complete = true;
      for (const s of missing) {
        const p = bestPiece(sim, list, kit, s, minAir);
        if (p === undefined) { complete = false; break; }
        if (!picks.includes(p)) picks.push(p);
      }
      if (!complete) continue;
      // Everything the kit displaces must fit: the kit pieces it takes off go to this storage
      const queue = dressQueue(c, sim, picks, (d) => !hasTag(d, kit.tag));
      const kitBack = queue.filter((s) => !s.on && !s.held).length;
      const spec = storageSpec(ship, a)!;
      if (stockCount(sim, list) - picks.length + kitBack > spec.slots) continue;
      if (reachableFirst(ship, c, walk, [a], 1) === null) continue;
      return { storage: a, queue };
    }
    return null;
  }
  // doff: the storage that holds the crew member's held items first, else the nearest that takes the kit back
  const kitPieces = wornUids(c.equipment).filter((u) => hasTag(defOf(sim, u), kit.tag));
  const holders = storagesNear(ship, sim, c, (x) => (sim.storage[x] ?? []).some((u) => sim.items[u]?.heldFor === c.id));
  const takers = storagesNear(ship, sim, c, (x) => {
    const spec = storageSpec(ship, x)!;
    return kitPieces.every((u) => accepts(spec.accepts, defOf(sim, u)!)) && stockCount(sim, sim.storage[x] ?? []) + kitPieces.length <= spec.slots;
  });
  const a = reachableFirst(ship, c, walk, [...holders, ...takers], 4);
  if (a === null) return null;
  const held = (sim.storage[a] ?? []).filter((u) => sim.items[u]?.heldFor === c.id);
  const queue: DressStep[] = [
    ...kitPieces.map((uid): DressStep => ({ uid, on: false, held: false })),
    ...held.map((uid): DressStep => ({ uid, on: true })),
  ];
  return { storage: a, queue };
}

/** Starts a dress action at the storage: the crew member walks there first. */
function startDress(c: CrewMember, storage: string, mode: DressMode, queue: DressStep[]): boolean {
  c.action = { kind: 'dress', storage, mode, queue, done: 0 };
  c.path = [];
  c.progress = 0;
  return true;
}

/**
 * Kits: an unsuited crew member fetches the EVA set before a job in unsafe air; a suited one returns it when it has
 * no job and stands in safe air; low air goes to refill. Returns true if an action was set.
 */
function kitTask(ship: Ship, sim: CrewWorld, c: CrewMember, walk: Walkable): boolean {
  for (const kit of KITS) {
    const mode = kitMode(ship, sim, c, walk, kit);
    if (mode === null || mode === 'outfit') continue;
    const found = findKitStorage(ship, sim, c, walk, kit, mode);
    if (!found) {
      if (mode === 'refill') return shelterLowAir(ship, sim, c, walk);
      if (mode === 'don') {
        // Outside work and no kit in any storage (SM6 phase 6)
        const spare = Object.values(sim.storage).some((l) => l.some((u) => hasTag(defOf(sim, u), kit.tag) && sim.items[u].heldFor === undefined && (sim.items[u].air ?? 1) >= (kit.minAir ?? 0) * (defOf(sim, u)!.air ?? 1)));
        if (!spare) writeLog(sim, { cat: 'crew', sev: 'warn', title: `No free ${kit.name}`, cell: c.cell, crew: c.id, text: `Needs ${kit.name}: none free.` });
      }
      return false;
    }
    if (mode === 'refill') releaseJobs(sim.jobs, c, false); // progress kept, as for unconsciousness (spec §4.3)
    startDress(c, found.storage, mode, found.queue);
    return true;
  }
  return false;
}

/** Low air and no refill storage in reach: the crew member goes to a safe room and keeps the gear until it can refill. */
function shelterLowAir(ship: Ship, sim: CrewWorld, c: CrewMember, walk: Walkable): boolean {
  const unsafe = walk.unsafe ?? new Set<string>();
  releaseJobs(sim.jobs, c, false);
  if (!unsafe.has(c.cell)) { c.action = null; return true; }
  const p = findNearest(ship, c.cell, (k) => !unsafe.has(k), walk);
  if (p && p.length) {
    c.path = p;
    c.action = { kind: 'walk', goal: 'air', target: p[p.length - 1] };
  } else {
    c.cooldown = RETRY_S;
  }
  return true;
}

/**
 * Everyday outfit (plan §4.8): an idle crew member compares their slots with the outfit the captain set.
 * On the first mismatch they fetch the wanted item from the nearest storage, or take off what they wear there.
 */
function outfitTask(ship: Ship, sim: CrewWorld, c: CrewMember, walk: Walkable): boolean {
  for (const key of ALL_SLOTS) {
    const want = c.outfit[key];
    if (want === undefined) continue;
    const worn = c.equipment[key];
    if (worn !== undefined && isSituational(defOf(sim, worn))) continue; // a kit piece is worn here
    if (want === 'none') {
      if (worn === undefined) continue;
      const def = defOf(sim, worn)!;
      const a = reachableFirst(ship, c, walk, storagesNear(ship, sim, c, (x) => accepts(storageSpec(ship, x)!.accepts, def) && hasRoom(ship, sim, x)));
      if (a === null) continue;
      return startDress(c, a, 'outfit', [{ uid: worn, on: false, held: false }]);
    }
    if (worn !== undefined && sim.items[worn]?.def === want) continue;
    const def = ITEMS[want];
    if (!def || isSituational(def) || def.hidden) continue;
    const displaced = worn !== undefined ? defOf(sim, worn) : undefined;
    const a = reachableFirst(ship, c, walk, storagesNear(ship, sim, c, (x) => {
      const list = sim.storage[x] ?? [];
      if (!list.some((u) => sim.items[u]?.def === want && sim.items[u].heldFor === undefined)) return false;
      return displaced === undefined || accepts(storageSpec(ship, x)!.accepts, displaced);
    }));
    if (a === null) continue;
    const pick = (sim.storage[a] ?? []).find((u) => sim.items[u]?.def === want && sim.items[u].heldFor === undefined)!;
    return startDress(c, a, 'outfit', dressQueue(c, sim, [pick], () => false));
  }
  return false;
}

/** Walks to the storage, then takes the next step of the dress action (one item at a time, at its dress time) */
function dressStep(ship: Ship, sim: CrewWorld, c: CrewMember, a: Extract<Action, { kind: 'dress' }>, dt: number, walk: Walkable): void {
  const r = walkTo(ship, c, a.storage, dt, walk);
  if (r === 'blocked') { c.action = null; c.cooldown = RETRY_S; return; }
  if (r !== 'arrived') return;
  if (a.mode === 'refill') { refillWorn(ship, sim, c, dt); return; }
  const step = a.queue[0];
  if (!step) {
    finishDress(sim, c, a.mode);
    c.action = null;
    return;
  }
  const item = sim.items[step.uid];
  const def = item ? ITEMS[item.def] : undefined;
  if (!item || !def) { a.queue.shift(); return; }
  a.done += dt;
  if (a.done < (def.dressS ?? DRESS_S_DEFAULT)) return;
  a.done = 0;
  a.queue.shift();
  const list = (sim.storage[a.storage] ??= []);
  if (step.on) {
    const i = list.indexOf(step.uid);
    if (i < 0) return; // taken meanwhile
    if (slotsOf(def).some((k) => c.equipment[k] !== undefined)) return; // the slot is busy: skip
    list.splice(i, 1);
    equip(c.equipment, def, step.uid);
    delete item.heldFor;
  } else {
    if (!wornUids(c.equipment).includes(step.uid)) return;
    unequip(c.equipment, step.uid);
    list.push(step.uid);
    if (step.held) item.heldFor = c.id;
    else delete item.heldFor;
  }
}

/** The log line when a kit action ends (plan §7 texts) */
function finishDress(sim: CrewWorld, c: CrewMember, mode: DressMode): void {
  const kit = KITS[0];
  if (mode === 'don' && kitReady(c, kit, sim)) {
    writeLog(sim, { cat: 'crew', sev: 'info', title: c.name + ' suited up', cell: c.cell, crew: c.id, text: `${c.name} puts on the ${kit.name}.` });
  } else if (mode === 'doff' && !wearsKit(c, kit, sim)) {
    writeLog(sim, { cat: 'crew', sev: 'info', title: c.name + ' took the suit off', cell: c.cell, crew: c.id, text: `${c.name} returns the ${kit.name}.` });
  }
}

/** The air item worn refills from the O2 tanks at the suit rate, until full or the tanks are empty (spec §4.5) */
function refillWorn(ship: Ship, sim: CrewWorld, c: CrewMember, dt: number): void {
  const air = airOfWorn(c.equipment, sim.items);
  if (!air) { c.action = null; return; }
  const o2Tanks = ship.machineList().filter((m) => m.type === 'o2tank');
  const have = o2Tanks.reduce((s, t) => s + (sim.tanks[t.anchor] ?? 0), 0);
  const give = Math.min(air.max - air.air, have, SUIT_REFILL_PER_S * dt);
  if (give > 0) {
    sim.items[air.uid].air = air.air + give;
    drainTanks(sim as unknown as AirState, o2Tanks, give);
  }
  if (air.air + Math.max(0, give) >= air.max || give <= 0) c.action = null;
}

/**
 * Storage machines (SM6 phase 6; equipment E1 and E2). A new one is stocked (a suit locker with two full EVA sets);
 * a removed one loses its items, with a log entry for each held one. A powered storage refills the air of its items
 * from the O2 tanks and repairs them while the machine works.
 */
function storageStep(ship: Ship, sim: CrewWorld, dt: number): void {
  const store = sim.storage;
  const kinds = (sim.storageKind ??= {});
  const anchors = [...ship.machines].filter(([, t]) => MACHINES[t]?.storage).map(([a]) => a);
  for (const k of Object.keys(store)) {
    if (anchors.includes(k)) continue;
    const lost = store[k];
    const kind = (MACHINES[kinds[k] ?? '']?.name ?? 'storage').toLowerCase();
    for (const uid of lost) {
      const it = sim.items[uid];
      const holder = it?.heldFor !== undefined ? sim.crew.find((x) => x.id === it.heldFor) : undefined;
      if (holder && it) {
        writeLog(sim, { cat: 'crew', sev: 'info', title: 'Gear lost', crew: holder.id, text: `${holder.name}'s ${ITEMS[it.def].name.toLowerCase()} was lost with the ${kind}.` });
      }
    }
    if (lost.length) writeLog(sim, { cat: 'system', sev: 'info', title: 'Gear lost', text: `${lost.length} item(s) were lost with the ${kind}.` });
    deleteItems(sim, lost);
    delete store[k];
    delete kinds[k];
  }
  for (const a of anchors) {
    kinds[a] = ship.machines.get(a)!;
    if (store[a] !== undefined) continue;
    store[a] = [];
    if (ship.machines.get(a) === 'anzugspind') {
      for (let n = 0; n < 2; n++) for (const id of EVA_SET) store[a].push(spawnItem(sim, id));
    }
  }
  const o2Tanks = ship.machineList().filter((m) => m.type === 'o2tank');
  for (const a of anchors) {
    if (!sim.powered.has(a)) continue;
    const spec = storageSpec(ship, a)!;
    const list = store[a];
    if (spec.refillsAir) {
      const airy = list.filter((u) => sim.items[u] && defOf(sim, u)?.air !== undefined);
      const need = airy.reduce((s, u) => s + Math.max(0, defOf(sim, u)!.air! - (sim.items[u].air ?? 0)), 0);
      if (need > 0) {
        // Shared between the items in need, in proportion to what each one lacks (as the vents share)
        const have = o2Tanks.reduce((s, t) => s + (sim.tanks[t.anchor] ?? 0), 0);
        const give = Math.min(need, have, SUIT_REFILL_PER_S * dt * airy.length);
        if (give > 0) {
          drainTanks(sim as unknown as AirState, o2Tanks, give);
          for (const u of airy) {
            const it = sim.items[u];
            const max = defOf(sim, u)!.air!;
            it.air = Math.min(max, (it.air ?? 0) + give * (Math.max(0, max - (it.air ?? 0)) / need));
          }
        }
      }
    }
    if (spec.repairsPerDay !== undefined && ship.conditionOf(a) > BROKEN_AT) {
      for (const u of list) {
        const it = sim.items[u];
        if (it) it.condition = Math.min(1, it.condition + (spec.repairsPerDay * dt) / DAY_SECONDS);
      }
    }
  }
}

// ---------- Corpses and gear (plan §4.9) ----------

/** The gear a corpse keeps that a recover job takes back (the items with a recover tag) */
export function recoverableGear(corpse: Corpse, sim: CrewWorld): number[] {
  return wornUids(corpse.equipment ?? {}).filter((u) => ITEMS[sim.items[u]?.def ?? '']?.tags.some((t) => RECOVER_TAGS.includes(t)));
}

/**
 * Makes sure a corpse with recoverable gear has a recover job when a storage takes the gear. Returns true when the
 * gear is being recovered (so the corpse waits for it) and false when there is nothing to wait for.
 */
export function ensureRecoverJob(ship: Ship, sim: CrewWorld, corpse: Corpse): boolean {
  const gear = recoverableGear(corpse, sim);
  if (!gear.length) return false;
  if (sim.jobs.some((j) => j.kind === 'recover' && j.corpse === corpse.id)) return true;
  const defs = gear.map((u) => ITEMS[sim.items[u].def]);
  const [cx, cy] = squareCenter(corpse.cell);
  const cands = Object.keys(sim.storage)
    .filter((a) => storageSpec(ship, a) !== null && defs.every((d) => accepts(storageSpec(ship, a)!.accepts, d)))
    .sort((a, b) => {
      const [ax, ay] = squareCenter(a);
      const [bx, by] = squareCenter(b);
      return Math.hypot(ax - cx, ay - cy) - Math.hypot(bx - cx, by - cy);
    });
  const to = cands[0];
  if (to === undefined) return false;
  addJob(sim.jobs, { kind: 'recover', cell: corpse.cell, to, corpse: corpse.id });
  return true;
}

/** Recover jobs for every corpse with gear; a job for a corpse that moved follows it */
function addRecoverJobs(ship: Ship, sim: CrewWorld): void {
  for (const corpse of sim.corpses) {
    ensureRecoverJob(ship, sim, corpse);
    for (const j of sim.jobs) if (j.kind === 'recover' && j.corpse === corpse.id && j.stage === 0) j.cell = corpse.cell;
  }
}

// ---------- Wear and seals (plan §4.4, §7) ----------

/**
 * What the worn gear does each step: the items wear out while worn (wearPerDay); a seal that drops below EVA_SEAL_MIN
 * is logged once ("Suit leaking"); an item that wears out is destroyed.
 */
function wearStep(sim: CrewWorld, c: CrewMember, dt: number): void {
  const leaking = (sim.leaking ??= []);
  for (const uid of wornUids(c.equipment)) {
    const it = sim.items[uid];
    const def = it ? ITEMS[it.def] : undefined;
    if (!it || !def) continue;
    if (def.wearPerDay) {
      it.condition = Math.max(0, it.condition - perDay(def.wearPerDay, dt));
      if (it.condition <= 0) { destroyWorn(sim, c, uid); continue; }
    }
    if (def.seals) {
      const bad = it.condition < EVA_SEAL_MIN;
      if (bad && !leaking.includes(uid)) {
        leaking.push(uid);
        writeLog(sim, {
          cat: 'crew', sev: 'danger', title: 'Suit leaking', crew: c.id, cell: c.cell,
          text: `${c.name}'s ${def.name.toLowerCase()} is leaking. Their ${def.covers.join(' and ')} ${def.covers.length > 1 ? 'are' : 'is'} not sealed.`,
        });
      } else if (!bad && leaking.includes(uid)) {
        leaking.splice(leaking.indexOf(uid), 1);
      }
    }
  }
}

// ---------- Ship log entries (SM6 phase 1) ----------
const STAGES = ['suffocation', 'poisoning', 'fever', 'malnourished', 'dehydrated'] as const;
const STAGE_LABEL: Record<string, string> = {
  suffocation: 'suffocation', poisoning: 'oxygen poisoning', fever: 'fever', malnourished: 'malnourished', dehydrated: 'dehydrated',
};
const STAGE_TEXT: Record<string, string> = {
  suffocation: 'suffocating', poisoning: 'suffering from oxygen poisoning', fever: 'feverish', malnourished: 'starving', dehydrated: 'dehydrated',
};
const CAUSE: Record<string, string> = {
  suffocation: 'suffocation', poisoning: 'oxygen poisoning', fever: 'fever', malnourished: 'starvation', dehydrated: 'dehydration', sleepDeprived: 'exhaustion',
  decompression: 'decompression',
};

/** The cause named in the log: the strongest condition, or a destroyed vital part. */
function causeOf(c: CrewMember): string {
  // A destroyed vital part is the cause (SM6 phase 1: "{part} destroyed")
  const lost = PARTS.find((p) => p.vital && c.body[p.id].health <= 0);
  if (lost) return `${partName(lost.id).toLowerCase()} destroyed`;
  let best: string | null = null;
  let bestSev = 0;
  for (const id of Object.keys(CAUSE)) {
    const s = condition(c, id as ConditionId);
    if (s > bestSev) { bestSev = s; best = CAUSE[id]; }
  }
  return best ?? 'a destroyed vital part';
}

/** A condition that crossed 0.5 upwards is logged once per crossing. `before` holds the values from before the step. */
function stageChanges(sim: CrewWorld, c: CrewMember, before: number[]): void {
  STAGES.forEach((id, i) => {
    if (before[i] < 0.5 && condition(c, id) >= 0.5) {
      writeLog(sim, {
        cat: 'crew', sev: 'warn', title: `${c.name}: ${STAGE_LABEL[id]}`, cell: c.cell, crew: c.id,
        text: `${c.name} is ${STAGE_TEXT[id]}.`,
      });
    }
  });
}

/** Unconsciousness and waking up are logged. */
function stateChanges(ship: Ship, sim: CrewWorld, c: CrewMember, before: CrewState): void {
  if (before !== 'unconscious' && c.state === 'unconscious') {
    writeLog(sim, {
      cat: 'crew', sev: 'warn', title: `${c.name} collapsed`, cell: c.cell, crew: c.id,
      text: `${c.name} lost consciousness in the ${roomName(ship, c.cell)}: ${causeOf(c)}.`,
    });
  } else if (before === 'unconscious' && c.state === 'awake') {
    writeLog(sim, { cat: 'crew', sev: 'info', title: `${c.name} woke up`, cell: c.cell, crew: c.id, text: `${c.name} is conscious again.` });
  }
}

/**
 * A living crew member breathes the air of their room: O2 is taken from the room, and CO2 is breathed out in its
 * place (RESP_QUOTIENT). Asleep they use less, at work more. A room with too little O2 gives what it has.
 */
function breathe(ship: Ship, sim: CrewWorld, c: CrewMember, dt: number): void {
  const room = ship.roomAt(c.cell);
  if (!room) return;
  const rate = c.genes.includes('metabolic_overdrive') ? OVERDRIVE : 1;
  const effort = c.state === 'asleep' ? 0.7 : c.action?.kind === 'job' || c.action?.kind === 'order' ? 1.3 : 1;
  const want = (O2_PER_PERSON_DAY * rate * effort * dt) / DAY_SECONDS;
  const g = gearStats(c.equipment, sim.items);
  if (g.airItem !== null && g.air > 0) {
    // The air item gives the air to breathe: the room is not touched and no CO2 goes into it
    sim.items[g.airItem].air = Math.max(0, g.air - want);
    return;
  }
  const have = sim.o2[room.anchor] ?? 0;
  const took = Math.min(want, have);
  sim.o2[room.anchor] = have - took;
  sim.co2[room.anchor] = (sim.co2[room.anchor] ?? 0) + took * RESP_QUOTIENT;
}

/**
 * Metabolism this game hour: a random speed from 70 % to 130 %, drawn from the crew member and the hour, so the same
 * run always gives the same numbers and no state is saved.
 */
export function metabolism(id: number, simTime: number): number {
  const hour = Math.floor(simTime / HOUR);
  let h = Math.imul(id + 1, 73856093) ^ Math.imul(hour + 7, 19349663);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  h ^= h >>> 15;
  return 0.7 + 0.6 * ((h >>> 0) / 4294967296);
}

function needsAndConditions(ship: Ship, c: CrewMember, sim: CrewWorld, dt: number, sick: Set<string>): void {
  const b = capacities(c.body, c.traits);
  const met = metabolism(c.id, sim.time ?? 0);
  const g = (c.genes.includes('metabolic_overdrive') ? OVERDRIVE : 1) * met;
  c.food = clamp01(c.food - perDay(FOOD_FALL_PER_DAY * g, dt));
  c.water = clamp01(c.water - perDay(WATER_FALL_PER_DAY * g, dt));
  if (c.state === 'asleep') {
    const bunk = c.action?.kind === 'sleep' && c.action.bunk !== null;
    c.rest = clamp01(c.rest + perDay(bunk ? REST_GAIN_BUNK_PER_DAY : REST_GAIN_FLOOR_PER_DAY, dt));
  } else if (c.state === 'unconscious') {
    c.rest = clamp01(c.rest + perDay(REST_GAIN_FLOOR_PER_DAY, dt));
  } else if (c.action?.kind === 'treat') {
    // Resting in the sickbay: the bunk rate, so a long treatment does not exhaust them
    c.rest = clamp01(c.rest + perDay(REST_GAIN_BUNK_PER_DAY, dt));
  } else {
    c.rest = clamp01(c.rest - perDay(REST_FALL_PER_DAY * met, dt));
  }

  // Healing: a treated crew member on a working med bed heals faster (SM6 phase 4)
  // A working med bed treats a crew member in treatment, and one who is unconscious (SM6 phase 5)
  const onMedBed = (c.action?.kind === 'treat' || c.state === 'unconscious') && sick.has(c.cell);
  healStep(c.body, dt, onMedBed ? MEDBED_HEAL_FACTOR : 1);

  // Malnourished: rises while there is no food, falls once there is
  const mal = condition(c, 'malnourished');
  setCondition(c, 'malnourished', c.food <= 0 ? mal + perDay(0.2, dt) : mal - perDay(0.5, dt));
  // Dehydrated: rises while there is no water, falls once there is
  const deh = condition(c, 'dehydrated');
  setCondition(c, 'dehydrated', c.water <= 0 ? deh + perDay(0.4, dt) : deh - perDay(0.8, dt));
  // Suffocation: rises where O2 is below O2_SUFFOCATE or CO2 above CO2_SUFFOCATE, faster the worse the air
  // and the less breathing capacity (poisoned lungs count as less)
  const o2 = levelAt(ship, sim, c.cell, 'o2');
  const co2 = levelAt(ship, sim, c.cell, 'co2');
  const poison = condition(c, 'poisoning');
  const breathingNow = b.breathing * (1 - 0.4 * poison);
  const sev = vacuumSeverity(ship, sim, c.cell);
  const gear = gearStats(c.equipment, sim.items);
  const breathingGear = gear.airItem !== null && gear.air > 0;
  const bad = breathingGear ? 0 : Math.max(
    Math.max(0, 1 - o2 / O2_SUFFOCATE),
    Math.min(1, Math.max(0, (co2 - CO2_SUFFOCATE) / CO2_SUFFOCATE)),
  );
  // Decompression (SM6 phase 5, equipment E2): each unsealed section lets through its share of the vacuum. Its surface
  // parts are hurt; the eyes and lungs take more while the head is open.
  const open = SECTIONS.reduce((s, k) => s + (gear.sealed[k] ? 0 : VACUUM_SHARE[k]), 0);
  const decomp = condition(c, 'decompression');
  if (sev > 0 && open > 0) {
    setCondition(c, 'decompression', decomp + DECOMP_PER_S * sev * open * dt);
    for (const s of SECTIONS) {
      if (gear.sealed[s]) continue;
      for (const part of surfaceParts(s)) {
        const rate = part === 'eye_l' || part === 'eye_r' ? VACUUM_EYES_PER_S : VACUUM_SURFACE_PER_S;
        injure(c.body, part, rate * sev * dt, 'vacuum');
      }
    }
    if (!gear.sealed.head) for (const id of ['lung_l', 'lung_r']) injure(c.body, id, VACUUM_LUNGS_PER_S * sev * dt, 'vacuum');
  } else {
    setCondition(c, 'decompression', decomp - DECOMP_RECOVER_PER_S * dt);
  }
  // Suffocation is acute (SM6 phase 5). In vacuum the decompression covers it, so it does not rise there,
  // except for someone sealed in a full set whose air is empty (plan §4.6): they suffocate at the vacuum rate.
  const suf = condition(c, 'suffocation');
  const emptySealed = sev > 0 && gear.fullySealed && !breathingGear;
  if (breathingGear) {
    setCondition(c, 'suffocation', suf - SUFFOCATION_RECOVER_PER_S * dt);
  } else if (emptySealed) {
    setCondition(c, 'suffocation', suf + SUFFOCATION_PER_S * sev * (2 - breathingNow) * g * dt);
  } else if (bad > 0) {
    if (sev === 0) setCondition(c, 'suffocation', suf + SUFFOCATION_PER_S * bad * (2 - breathingNow) * g * dt);
  } else {
    setCondition(c, 'suffocation', suf - SUFFOCATION_RECOVER_PER_S * dt);
  }
  // Oxygen poisoning: builds slowly while O2 is above O2_SAFE_MAX, falls slowly otherwise
  setCondition(c, 'poisoning', o2 > O2_SAFE_MAX
    ? poison + perDay(0.15 * (o2 / O2_SAFE_MAX - 1) * 10, dt)
    : poison - perDay(0.05, dt));
  // Sleep deprived: shown once rest is below half
  setCondition(c, 'sleepDeprived', c.rest < 0.5 ? 1 - c.rest : 0);

  // Fever: caught on a contaminated triangle (less likely with immunity), rises untreated, falls in the sickbay
  const fev = condition(c, 'fever');
  const contam = sim.contamination[c.cell] ?? 0;
  if (fev === 0) {
    // Immunity cuts the chance by up to 90 % (a healthy crew member still has a small chance)
    const exposure = 1 - 0.9 * immunity(c.body, c.traits);
    if (contam > 0 && sim.rng() < (contam / 100) * FEVER_CATCH_PER_S * exposure * dt) {
      setCondition(c, 'fever', FEVER_START);
    }
  } else {
    setCondition(c, 'fever', fev + perDay(sick.has(c.cell) ? -FEVER_TREAT_PER_DAY : FEVER_RISE_PER_DAY, dt));
  }

  const fatal = condition(c, 'malnourished') >= 1 || condition(c, 'dehydrated') >= 1
    || condition(c, 'suffocation') >= 1 || condition(c, 'poisoning') >= 1 || condition(c, 'fever') >= 1
    || condition(c, 'decompression') >= 1 || vitalDestroyed(c.body);
  if (fatal) c.state = 'dead';
}

/** Work speed factor: slower in pain (SM6 phase 4). */
function painSpeed(body: Body): number {
  return pain(body) >= PAIN_SLOW_AT ? PAIN_WORK_FACTOR : 1;
}

/**
 * Logs parts that were lost, the start of treatment for injuries and the end of an injury (SM6 phase 4).
 */
function bodyChanges(sim: CrewWorld, c: CrewMember): void {
  const seen = ((sim.seenHealth ??= {})[c.id] ??= {});
  for (const p of PARTS) {
    const now = c.body[p.id].health;
    const prev = seen[p.id] ?? now;
    seen[p.id] = now;
    if (prev > 0 && now === 0) {
      const name = partName(p.id);
      writeLog(sim, {
        cat: 'crew', sev: 'danger', title: `${c.name}: ${name} lost`, cell: c.cell, crew: c.id,
        text: `${c.name} lost the ${name.toLowerCase()} (${c.body[p.id].cause ?? 'other'}).`,
      });
    }
  }
  const hurt = (sim.hurt ??= []);
  const treating = (sim.treating ??= []);
  const damaged = PARTS.some((p) => !c.body[p.id].missing && c.body[p.id].health < 1);
  if (damaged && !hurt.includes(c.id)) hurt.push(c.id);
  if (!damaged && hurt.includes(c.id)) {
    hurt.splice(hurt.indexOf(c.id), 1);
    writeLog(sim, { cat: 'crew', sev: 'info', title: `${c.name} healed`, cell: c.cell, crew: c.id, text: `${c.name}'s injuries have healed.` });
  }
  const now = c.action?.kind === 'treat' && injured(c.body);
  const was = treating.includes(c.id);
  if (now && !was) {
    treating.push(c.id);
    writeLog(sim, { cat: 'crew', sev: 'info', title: `${c.name} in the sickbay`, cell: c.cell, crew: c.id, text: `${c.name} is being treated for injuries.` });
  } else if (!now && was) {
    treating.splice(treating.indexOf(c.id), 1);
  }
}

function goUnconscious(sim: CrewWorld, c: CrewMember): void {
  c.state = 'unconscious';
  c.action = null;
  c.path = [];
  c.progress = 0;
  releaseJobs(sim.jobs, c, false);
}

/** Unconsciousness from low consciousness (suffocation, oxygen poisoning, fever) and from sleep deprivation. */
function consciousness(sim: CrewWorld, c: CrewMember, dt: number): void {
  const cons = capacities(c.body, c.traits).consciousness
    * (1 - 0.8 * condition(c, 'suffocation')) * (1 - 0.3 * condition(c, 'poisoning')) * (1 - 0.5 * condition(c, 'fever'))
    * (1 - PAIN_CONSCIOUSNESS * pain(c.body)) * Math.max(0, 1 - DECOMP_CONSCIOUSNESS * condition(c, 'decompression'));
  if (c.state !== 'unconscious' && cons < 0.1) { goUnconscious(sim, c); return; }
  if (c.state === 'unconscious') {
    if (cons >= 0.3 && c.rest >= 0.5) c.state = 'awake';
    return;
  }
  if (c.state === 'awake' && c.rest < PASS_OUT_REST) {
    // No chance above PASS_OUT_REST, rising linearly to one per game hour at empty rest
    const perHour = (PASS_OUT_REST - c.rest) / PASS_OUT_REST;
    if (sim.rng() < (perHour * dt) / HOUR) goUnconscious(sim, c);
  }
}

function die(ship: Ship, sim: CrewWorld, c: CrewMember): void {
  writeLog(sim, {
    cat: 'death', sev: 'danger', title: `${c.name} died`, cell: c.cell, crew: c.id,
    text: `${c.name} died in the ${roomName(ship, c.cell)}: ${causeOf(c)}.`,
  });
  c.state = 'dead';
  c.action = null;
  c.path = [];
  releaseJobs(sim.jobs, c, true);
  dropCarried(ship, sim.corpses, c, sim);
  // Held items lose their holder: they are free stock now (plan §5)
  for (const it of Object.values(sim.items)) if (it.heldFor === c.id) delete it.heldFor;
  const id = Math.max(0, ...sim.corpses.map((k) => k.id)) + 1;
  // A dead crew member keeps what they wore (plan §4.9)
  sim.corpses.push({ id, name: c.name, cell: c.cell, age: 0, equipment: { ...c.equipment } });
  c.equipment = {};
}

/** A crew member's priority for a job kind; saves from before a kind existed get the default. */
function prio(c: CrewMember, k: JobKind): number {
  return c.priority[k] ?? defaultPriorities()[k];
}

/** The open job of the highest priority that the crew member can reach (nearest first). Takes it. */
function pickJob(ship: Ship, sim: CrewWorld, c: CrewMember, walk: Walkable): boolean {
  const open = sim.jobs.filter((j) => j.assignee === null && prio(c, j.kind) > 0);
  if (!open.length) return false;
  const dist = (k: string): number => {
    const [x, y] = squareCenter(k);
    const [cx, cy] = squareCenter(c.cell);
    return Math.hypot(x - cx, y - cy);
  };
  open.sort((a, b) => prio(c, b.kind) - prio(c, a.kind) || dist(jobTarget(a)) - dist(jobTarget(b)));
  // Paths are searched for the first few only (performance)
  for (const j of open.slice(0, 4)) {
    const t = jobTarget(j);
    // Firefighters walk to a cell in reach of the fire themselves (extinguishStep); the room anchor may be burning
    if (j.kind !== 'extinguish' && t !== c.cell && findPath(ship, c.cell, t, walk) === null) continue;
    j.assignee = c.id;
    c.action = { kind: 'job', jobId: j.id };
    return true;
  }
  return false;
}

/** Chooses what to do next, by urgency: air, water, food, rest, fever, then jobs. */
function decide(ship: Ship, sim: CrewWorld, c: CrewMember, walk: Walkable, sick: Set<string>): void {
  if (walk.unsafe?.has(c.cell) && !walk.suited) {
    // Unsafe air: head for the nearest triangle with safe air (a closed door on the way is an escape)
    const unsafe = walk.unsafe;
    const p = findNearest(ship, c.cell, (k) => !unsafe.has(k), walk);
    if (p && p.length) {
      c.path = p;
      c.action = { kind: 'walk', goal: 'air', target: p[p.length - 1] };
    } else {
      c.cooldown = FLEE_RETRY_S;
    }
    return;
  }
  if (fleeFire(ship, sim, c, walk)) return;
  if (badAir(ship, sim, c.cell, condition(c, 'poisoning') > 0)) {
    const p = findNearest(ship, c.cell, (k) => breathable(ship, sim, k), walk);
    if (p && p.length) {
      c.path = p;
      c.action = { kind: 'walk', goal: 'air', target: p[p.length - 1] };
    } else {
      c.cooldown = RETRY_S;
    }
    return;
  }
  const speed = ship.roomAt(c.cell)?.type === 'Crew quarters' ? QUARTERS_SPEED : 1;
  if (c.water < NEED_LOW && sim.water > 0) {
    c.action = { kind: 'drink', left: (DRINK_MINUTES / 60 * HOUR) / speed };
    return;
  }
  if (c.food < NEED_LOW && sim.food > 0) {
    c.action = { kind: 'eat', left: (EAT_HOURS * HOUR) / speed };
    return;
  }
  if (c.rest < NEED_LOW) {
    // Going to sleep: the kit is returned first, if a storage is within SUIT_SLEEP_RANGE squares (SM6 phase 6, E3)
    if (wearsKit(c, KITS[0], sim) && !walk.unsafe?.has(c.cell)) {
      const found = findKitStorage(ship, sim, c, walk, KITS[0], 'doff');
      if (found !== null) {
        const [x, y] = squareCenter(found.storage);
        const [cx, cy] = squareCenter(c.cell);
        if (Math.hypot(x - cx, y - cy) <= SUIT_SLEEP_RANGE) {
          startDress(c, found.storage, 'doff', found.queue);
          return;
        }
      }
    }
    if (c.bunk !== null && squareAnchor(c.cell) === squareAnchor(c.bunk)) { sleepHere(c, c.bunk); return; }
    if (c.bunk !== null) {
      const p = findPath(ship, c.cell, c.bunk, walk);
      if (p) {
        c.path = p;
        c.action = { kind: 'walk', goal: 'bunk', target: c.bunk };
        return;
      }
    }
    sleepHere(c, null); // no bunk or no way to it: sleep on the floor
    return;
  }
  // A crew member interrupted by hunger or thirst goes back to the sickbay until healed enough (SM6 phase 4: leaves at 0.9)
  const inTreatment = (sim.treating ?? []).includes(c.id) && !healedEnough(c.body);
  if ((condition(c, 'fever') >= FEVER_SEEK || injured(c.body) || inTreatment) && sick.size) {
    if (sick.has(c.cell)) { c.action = { kind: 'treat' }; return; }
    const p = findNearest(ship, c.cell, (k) => sick.has(k), walk);
    if (p && p.length) {
      c.path = p;
      c.action = { kind: 'walk', goal: 'sickbay', target: p[p.length - 1] };
      return;
    }
  }
  if (kitTask(ship, sim, c, walk)) return;
  // A job already in hand comes first (a carrier who was unconscious goes on with it)
  const mine = sim.jobs.find((j) => j.assignee === c.id);
  if (mine) { c.action = { kind: 'job', jobId: mine.id }; return; }
  if (c.searchWait > 0) return;
  if (!pickJob(ship, sim, c, walk)) {
    pickOrder(ship, sim, c, walk);
    // Lowest priority: the everyday outfit, checked every OUTFIT_CHECK_S of idle time (E3)
    if (c.action === null && (c.outfitWait ?? 0) <= 0) {
      c.outfitWait = OUTFIT_CHECK_S;
      outfitTask(ship, sim, c, walk);
    }
    // Nothing reachable: wait a moment before searching again (needs are still checked every step)
    if (c.action === null) c.searchWait = SEARCH_RETRY_S;
  }
}

/**
 * The nearest planned construction order this crew member can reach that nobody else works on. Takes it.
 * Orders are worked at the built side of their triangle or edge, so walls and doors wait for their floor.
 */
function pickOrder(ship: Ship, sim: CrewWorld, c: CrewMember, walk: Walkable): boolean {
  if (ship.orders.size === 0 || c.priority.build === 0) return false;
  const taken = new Set<string>();
  for (const x of sim.crew) if (x.id !== c.id && x.action?.kind === 'order') taken.add(x.action.id);
  // One stand point per order: the built side it is worked from. Every order is considered, not only the nearest few.
  const byStand = new Map<string, string>();
  for (const [id, o] of ship.orders) {
    if (taken.has(id)) continue;
    const stand = orderStand(ship, o);
    if (stand !== null && !byStand.has(stand)) byStand.set(stand, id);
  }
  if (!byStand.size) return false;
  const start = (id: string) => {
    c.action = { kind: 'order', id, done: 0, need: orderWork(ship, ship.orders.get(id)!) };
    return true;
  };
  const here = byStand.get(c.cell);
  if (here !== undefined) return start(here);
  // The nearest stand this crew member can walk to, in one search
  const p = findNearest(ship, c.cell, (k) => byStand.has(k), walk);
  if (p && p.length) return start(byStand.get(p[p.length - 1])!);
  // Orders exist but none is reachable: look again in a few seconds (path searches are not free)
  c.cooldown = RETRY_S;
  return false;
}

/** Works on a construction order: walk to its built side, work, then make the change on the ship. */
function orderStep(ship: Ship, sim: CrewWorld, c: CrewMember, a: Extract<Action, { kind: 'order' }>, dt: number, walk: Walkable): void {
  const o = ship.orders.get(a.id);
  if (!o) { c.action = null; return; }
  const stand = orderStand(ship, o);
  if (stand === null) { c.action = null; c.cooldown = RETRY_S; return; }
  const r = walkTo(ship, c, stand, dt, walk);
  if (r === 'blocked') { c.action = null; c.cooldown = RETRY_S; return; }
  if (r !== 'arrived') return;
  c.skills.construction += dt;
  a.done += dt * skillSpeed(c.skills.construction) * painSpeed(c.body);
  if (a.done < (a.need ?? orderWork(ship, o))) return;
  ship.removeOrder(a.id);
  if (!applyOrder(ship, o)) sim.notes.push(`A ${ORDER_NAMES[o.what]} order was dropped: the ship does not allow it there.`);
  c.action = null;
}

function sleepHere(c: CrewMember, bunk: string | null): void {
  c.state = 'asleep';
  c.action = { kind: 'sleep', bunk };
}

function runAction(ship: Ship, sim: CrewWorld, c: CrewMember, dt: number, walk: Walkable, sick: Set<string>): void {
  if (c.state === 'unconscious' || c.state === 'dead') return;
  if (c.searchWait > 0) c.searchWait = Math.max(0, c.searchWait - dt);
  if (c.action === null) {
    if (c.cooldown > 0) { c.cooldown -= dt; return; }
    decide(ship, sim, c, walk, sick);
    if (c.action === null) return;
  }
  const a = c.action!;
  if (a.kind === 'walk') {
    walkAction(ship, c, a, dt, walk);
  } else if (a.kind === 'job') {
    jobStep(ship, sim, c, a.jobId, dt, walk);
  } else if (a.kind === 'order') {
    orderStep(ship, sim, c, a, dt, walk);
  } else if (a.kind === 'dress') {
    dressStep(ship, sim, c, a, dt, walk);
  } else if (a.kind === 'treat') {
    // Stays in the sickbay until the fever is gone; a hungry or thirsty crew member goes to eat or drink first
    if ((condition(c, 'fever') < 0.05 && healedEnough(c.body)) || c.food < NEED_LOW || c.water < NEED_LOW) c.action = null;
  } else if (a.kind === 'eat') {
    a.left -= dt;
    if (a.left <= 0) {
      // The meal costs what the need was missing (one day of food is one unit)
      const fill = 1 - c.food;
      sim.food = Math.max(0, sim.food - FOOD_PER_PERSON_DAY * fill);
      c.food = 1;
      c.action = null;
    }
  } else if (a.kind === 'drink') {
    a.left -= dt;
    if (a.left <= 0) {
      const liters = Math.min(sim.water, WATER_PER_PERSON_DAY * (1 - c.water));
      sim.water -= liters;
      sim.wastewater += liters;
      c.water = 1;
      c.action = null;
    }
  } else if (a.kind === 'sleep') {
    if (c.rest >= 1) {
      c.state = 'awake';
      c.action = null;
    }
  }
}

type WalkResult = 'arrived' | 'moving' | 'blocked';

/** Moves the crew member one step along their path toward `target`. */
function walkTo(ship: Ship, c: CrewMember, target0: string, dt: number, walk: Walkable): WalkResult {
  // Crew stand on squares: positions and targets are normalised to square anchors (overhaul step 4)
  c.cell = squareAnchor(c.cell);
  const target = squareAnchor(target0);
  if (c.cell === target) { c.path = []; c.progress = 0; return 'arrived'; }
  if (c.path.length === 0) {
    const p = findPath(ship, c.cell, target, walk);
    if (!p || !p.length) return 'blocked';
    c.path = p;
  }
  // The goal machine may be walked on in full (a bunk covers a whole square)
  const stepWalk: Walkable = { ...walk, goalAnchor: walk.occ.get(target) };
  c.progress += WALK_HOPS_PER_SEC * capacities(c.body, c.traits).moving * (walk.walkFactor ?? 1)
    * (c.carrying?.kind === 'crew' ? RESCUE_CARRY_SPEED : 1) * dt;
  while (c.progress >= 1 && c.path.length) {
    const next = c.path[0];
    const edge = edgeBetween(c.cell, next);
    if (edge !== null && stepWalk.airlock?.has(edge) && stepWalk.closedDoors.has(edge)) {
      // A closed airlock door: wait here and ask for it (SM6 phase 7)
      stepWalk.onAirlock?.(edge);
      return 'moving';
    }
    if (edge === null || !canStep(ship, c.cell, next, edge, stepWalk)) {
      // A door closed or the way is blocked: plan again on the next step
      c.path = [];
      c.progress = 0;
      return 'moving';
    }
    // Passing a pressure-closed door moves gas (applied by the air step)
    if (stepWalk.closedDoors.has(edge)) {
      stepWalk.gulps?.push({ edge, from: c.cell, to: next, name: c.name });
    }
    c.cell = next;
    c.path.shift();
    c.progress -= 1;
  }
  return c.cell === target ? 'arrived' : 'moving';
}

function walkAction(ship: Ship, c: CrewMember, a: Extract<Action, { kind: 'walk' }>, dt: number, walk: Walkable): void {
  const r = walkTo(ship, c, a.target, dt, walk);
  if (r === 'blocked') { c.action = null; c.cooldown = RETRY_S; return; }
  if (r !== 'arrived') return;
  c.path = [];
  c.progress = 0;
  if (a.goal === 'bunk') sleepHere(c, a.target);
  else if (a.goal === 'sickbay') c.action = { kind: 'treat' };
  else c.action = null;
}

/** One step of a job: walk to the stage's triangle, work there, and finish the stage when the work is done. */
function jobStep(ship: Ship, sim: CrewWorld, c: CrewMember, jobId: number, dt: number, walk: Walkable): void {
  const job = sim.jobs.find((j) => j.id === jobId);
  if (!job) { c.action = null; return; }
  if (job.kind === 'rescue') { rescueStep(ship, sim, c, job, dt, walk); return; }
  if (job.kind === 'extinguish') { extinguishStep(ship, sim, c, job, dt, walk); return; }
  job.assignee = c.id;
  const r = walkTo(ship, c, jobTarget(job), dt, walk);
  if (r === 'blocked') {
    // No way there: free a first stage for someone else; a carrier keeps the job and tries again later
    if (job.stage === 0) job.assignee = null;
    c.action = null;
    c.cooldown = RETRY_S;
    return;
  }
  if (r !== 'arrived') return;
  const skill = jobSkill(job); // null for a job with no skill (recover)
  const speed = skill ? skillSpeed(c.skills[skill]) : 1;
  job.done += dt * speed * painSpeed(c.body) * (walk.workFactor ?? 1);
  if (skill !== null) c.skills[skill] += dt;
  if (job.done >= (job.work ?? WORK_S[job.kind])) {
    const finished = finishStage(ship, sim, sim, c, job, sim.notes);
    if (finished) c.action = null;
  }
}
