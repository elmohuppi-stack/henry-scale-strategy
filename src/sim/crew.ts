// Crew: needs, conditions, consciousness, behaviour, jobs, death, corpses, fever (M5a–M5c).
// Rules: docs/Crew mechanics.md. Numbers are placeholders.
//
// Per step, each living crew member: breathes from their room, needs fall, conditions rise or fall,
// consciousness is checked, and then the current action runs or a new one is chosen.
// Needs are per game day; action times are in game time; walking speed is in triangle hops per real second;
// job work and skills are in real seconds.

import {
  DAY_SECONDS, FOOD_PER_PERSON_DAY, O2_PER_PERSON_DAY, CO2_SUFFOCATE, O2_SAFE_MAX, O2_SUFFOCATE, RESP_QUOTIENT, WATER_PER_PERSON_DAY,
  LOW_PRESSURE_KPA, VACUUM_KPA, DECOMP_PER_S, DECOMP_RECOVER_PER_S, DECOMP_CONSCIOUSNESS, DECOMP_INJURY_PER_S, SUFFOCATION_PER_S,
  SUFFOCATION_RECOVER_PER_S, SUIT_O2, SUIT_START_MIN, SUIT_DON_S, SUIT_DOFF_S, SUIT_WORK_FACTOR, SUIT_WALK_FACTOR, SUIT_REFILL_PER_S,
  RESCUE_CARRY_SPEED, SUIT_RETURN_AT, SUITS_PER_LOCKER, SUIT_SLEEP_RANGE,
} from './constants';
import { badAir, breathable, drainTanks, levelAt, levelOf, type AirState } from './air';
import { avoidSet, burningNear, burningRooms, burnsAdjacent, EXTINGUISH_PER_S, FIRE_AVOID_I } from './fire';
import { capacities, freshBody, healedEnough, healStep, immunity, injure, injured, PARTS, pain, type Body, vitalDestroyed } from './body';
import { partName } from '../ui/format';
import { canStep, findNearest, findPath, type Gulp, type Walkable } from './path';
import { requestAirlock, type AirlockState } from './airlock';
import type { DirectorState } from './events';
import { cellKey, centroid, EDGE_INDICES, edgeKey, neighbor, parseCell, squareCenter } from './grid';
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
const WATER_FALL_PER_DAY = 1;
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
  | { kind: 'suit'; locker: string; mode: 'don' | 'doff' | 'refill'; done: number }
  | { kind: 'treat' };

/** A suit worn by a crew member: the O2 left in it (SM6 phase 6). */
export interface SuitState {
  air: number;
}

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
  /** The suit worn, or null (SM6 phase 6) */
  suit: SuitState | null;
  /** The crew member carrying this one (rescue), or null */
  carriedBy: number | null;
}

export interface Corpse {
  id: number;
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
  /** Suits held in each suit locker, by anchor: the O2 in each suit (SM6 phase 6); absent in older saves */
  lockers?: Record<string, number[]>;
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
    carrying: null, priority: defaultPriorities(), skills: defaultSkills(), traits: [], genes: [], suit: null, carriedBy: null,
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
  return { crew, corpses: [], jobs: [], contamination: {}, stats: { buried: 0, jettisoned: 0 }, log: [] };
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
function edgeBetween(a: string, b: string): string | null {
  const [i, j, d] = parseCell(a);
  for (const e of EDGE_INDICES) {
    if (cellKey(...neighbor(i, j, d, e)) === b) return edgeKey(i, j, d, e);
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
    airlock: ship.airlockDoors, passAirlock: true, onAirlock: (edge) => requestAirlock(ship, sim, edge),
  };
  const sick = sickbayCells(ship, sim.powered);
  lockersStep(ship, sim, dt);
  addRescueJobs(ship, sim, unsafe);
  for (const c of sim.crew) {
    if (!isAlive(c)) continue;
    const cw: Walkable = { ...walk, suited: isSuited(c) };
    const stages = STAGES.map((id) => condition(c, id));
    breathe(ship, sim, c, dt);
    needsAndConditions(ship, c, sim, dt, sick);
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
    // Suit air running low: stop work and go back to a locker, if one can be reached (SM6 phase 6)
    if (c.state !== 'unconscious' && c.suit !== null && c.suit.air < SUIT_RETURN_AT * SUIT_O2
      && (c.action?.kind === 'job' || c.action?.kind === 'order') && findLocker(ship, sim, c, cw, 'doff') !== null) {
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
  const here = sim.fire?.[c.cell] ?? 0;
  const burn = burningRooms(ship, sim);
  const room = ship.roomAt(c.cell)?.anchor;
  const firefighting = sim.jobs.some((j) => j.kind === 'extinguish' && j.assignee === c.id);
  if (!(here > 0 || (room !== undefined && burn.has(room) && !firefighting))) return false;
  const p = findNearest(ship, c.cell, (k) => !((sim.fire?.[k] ?? 0) > 0) && !burn.has(ship.roomAt(k)?.anchor ?? ''), walk);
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
  const reach = (k: string): boolean => (sim.fire?.[k] ?? 0) <= FIRE_AVOID_I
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

// ---------- Vacuum, suits and lockers (SM6 phases 5 and 6) ----------
const FLEE_RETRY_S = 0.5;

/** Does the crew member wear a suit with air left? */
export function isSuited(c: CrewMember): boolean {
  return c.suit !== null && c.suit.air > 0;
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

/**
 * Lockers (SM6 phase 6): a built locker holds two full suits; a removed one loses them.
 * A powered locker refills the suits it holds from the O2 of its room, shared between the suits in need.
 */
function lockersStep(ship: Ship, sim: CrewWorld, dt: number): void {
  const lockers = (sim.lockers ??= {});
  const anchors = [...ship.machines].filter(([, t]) => t === 'anzugspind').map(([a]) => a);
  for (const k of Object.keys(lockers)) if (!anchors.includes(k)) delete lockers[k];
  for (const a of anchors) if (lockers[a] === undefined) lockers[a] = Array.from({ length: SUITS_PER_LOCKER }, () => SUIT_O2);
  const o2Tanks = ship.machineList().filter((m) => m.type === 'o2tank');
  for (const a of anchors) {
    if (!sim.powered.has(a)) continue;
    const list = lockers[a];
    const need = list.reduce((s, v) => s + Math.max(0, SUIT_O2 - v), 0);
    if (need <= 0) continue;
    // Suits refill from the O2 tanks (SM6 phase 6), shared in proportion to what each tank holds, as the vents share
    const have = o2Tanks.reduce((s, t) => s + (sim.tanks[t.anchor] ?? 0), 0);
    const give = Math.min(need, have, SUIT_REFILL_PER_S * dt * list.length);
    if (give <= 0) continue;
    drainTanks(sim as unknown as AirState, o2Tanks, give);
    for (let i = 0; i < list.length; i++) list[i] = Math.min(SUIT_O2, list[i] + give * (Math.max(0, SUIT_O2 - list[i]) / need));
  }
}

/**
 * Suits: an unsuited crew member fetches a suit before a job in unsafe air; a suited one returns it when it
 * has no job and stands in safe air. Returns true if an action was set.
 */
function suitTask(ship: Ship, sim: CrewWorld, c: CrewMember, walk: Walkable): boolean {
  const mode = suitMode(ship, sim, c, walk);
  if (mode === null) return false;
  const a = findLocker(ship, sim, c, walk, mode);
  if (a === null) {
    if (mode === 'refill') return shelterLowAir(ship, sim, c, walk);
    // Outside work and no suit in any locker (SM6 phase 6)
    if (mode === 'don' && !Object.values(sim.lockers ?? {}).some((l) => l.some((v) => v >= SUIT_START_MIN * SUIT_O2))) {
      writeLog(sim, { cat: 'crew', sev: 'warn', title: 'No EVA suit', cell: c.cell, crew: c.id, text: 'Needs an EVA suit: none free.' });
    }
    return false;
  }
  if (mode === 'refill') releaseJobs(sim.jobs, c, false); // progress kept, as for unconsciousness (spec §4.3)
  c.action = { kind: 'suit', locker: a, mode, done: 0 };
  c.path = [];
  c.progress = 0;
  return true;
}

/** Low air and no locker with a free slot: the crew member goes to a safe room and keeps the suit until a slot frees (spec §4.3). */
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

/** Whether the crew member should take a suit ('don'), take it off ('doff'), refill the one worn ('refill'), or neither (null). */
function suitMode(ship: Ship, sim: CrewWorld, c: CrewMember, walk: Walkable): 'don' | 'doff' | 'refill' | null {
  const unsafe = walk.unsafe ?? new Set<string>();
  const jobOutside = sim.jobs.some((j) => j.assignee === null && prio(c, j.kind) > 0 && unsafe.has(jobTarget(j)));
  const orderOutside = [...ship.orders.values()].some((o) => {
    const s = orderStand(ship, o);
    return s !== null && unsafe.has(s);
  });
  const outside = jobOutside || orderOutside;
  if (c.suit === null) return outside ? 'don' : null;
  const holding = sim.jobs.some((j) => j.assignee === c.id);
  const lowAir = c.suit.air < SUIT_RETURN_AT * SUIT_O2;
  if (lowAir) return 'refill';
  if (!outside && !holding && !unsafe.has(c.cell)) return 'doff';
  return null;
}

/** The nearest reachable locker that can serve the mode (a suit to take, or room to return one). */
function findLocker(ship: Ship, sim: CrewWorld, c: CrewMember, walk: Walkable, mode: 'don' | 'doff' | 'refill'): string | null {
  const lockers = sim.lockers ?? {};
  const cands = Object.keys(lockers)
    .filter((a) => ship.machines.get(a) === 'anzugspind' && sim.powered.has(a))
    .filter((a) => (mode === 'don' ? lockers[a].some((v) => v >= SUIT_START_MIN * SUIT_O2) : lockers[a].length < SUITS_PER_LOCKER))
    .map((a) => {
      const [x, y] = centroid(...parseCell(a));
      const [cx, cy] = centroid(...parseCell(c.cell));
      return { a, d: Math.hypot(x - cx, y - cy) };
    })
    .sort((p, q) => p.d - q.d);
  for (const { a } of cands.slice(0, 3)) if (findPath(ship, c.cell, a, walk) !== null) return a;
  return null;
}

/** Walks to the locker, then puts a suit on (the fullest one) or takes the worn suit off and returns it. */
function suitStep(ship: Ship, sim: CrewWorld, c: CrewMember, a: Extract<Action, { kind: 'suit' }>, dt: number, walk: Walkable): void {
  const r = walkTo(ship, c, a.locker, dt, walk);
  if (r === 'blocked') { c.action = null; c.cooldown = RETRY_S; return; }
  if (r !== 'arrived') return;
  if (a.mode === 'refill') {
    // The worn suit refills from the O2 tanks at the suit rate, until full or the tanks are empty (spec §4.5)
    if (c.suit === null) { c.action = null; return; }
    const o2Tanks = ship.machineList().filter((m) => m.type === 'o2tank');
    const have = o2Tanks.reduce((s, t) => s + (sim.tanks[t.anchor] ?? 0), 0);
    const give = Math.min(SUIT_O2 - c.suit.air, have, SUIT_REFILL_PER_S * dt);
    if (give > 0) {
      c.suit.air += give;
      drainTanks(sim as unknown as AirState, o2Tanks, give);
    }
    if (c.suit.air >= SUIT_O2 || give <= 0) c.action = null;
    return;
  }
  a.done += dt;
  if (a.done < (a.mode === 'don' ? SUIT_DON_S : SUIT_DOFF_S)) return;
  const lockers = (sim.lockers ??= {});
  const list = lockers[a.locker] ?? (lockers[a.locker] = []);
  if (a.mode === 'don') {
    let best = -1;
    for (let i = 0; i < list.length; i++) if (best < 0 || list[i] > list[best]) best = i;
    if (best >= 0) {
      c.suit = { air: list[best] };
      list.splice(best, 1);
      writeLog(sim, { cat: 'crew', sev: 'info', title: c.name + ' suited up', cell: c.cell, crew: c.id, text: c.name + ' puts on a suit.' });
    }
  } else if (c.suit !== null) {
    list.push(c.suit.air);
    c.suit = null;
    writeLog(sim, { cat: 'crew', sev: 'info', title: c.name + ' took the suit off', cell: c.cell, crew: c.id, text: c.name + ' returns the suit to the locker.' });
  }
  c.action = null;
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
      cat: 'crew', sev: 'danger', title: `${c.name} collapsed`, cell: c.cell, crew: c.id,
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
  if (c.suit !== null && c.suit.air > 0) {
    // A suit gives the air to breathe: the room is not touched and no CO2 goes into it
    c.suit.air = Math.max(0, c.suit.air - want);
    return;
  }
  const have = sim.o2[room.anchor] ?? 0;
  const took = Math.min(want, have);
  sim.o2[room.anchor] = have - took;
  sim.co2[room.anchor] = (sim.co2[room.anchor] ?? 0) + took * RESP_QUOTIENT;
}

function needsAndConditions(ship: Ship, c: CrewMember, sim: CrewWorld, dt: number, sick: Set<string>): void {
  const b = capacities(c.body, c.traits);
  const g = c.genes.includes('metabolic_overdrive') ? OVERDRIVE : 1;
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
    c.rest = clamp01(c.rest - perDay(REST_FALL_PER_DAY, dt));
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
  const suited = isSuited(c);
  const bad = suited ? 0 : Math.max(
    Math.max(0, 1 - o2 / O2_SUFFOCATE),
    Math.min(1, Math.max(0, (co2 - CO2_SUFFOCATE) / CO2_SUFFOCATE)),
  );
  // Decompression (SM6 phase 5): unsuited in thin air, the body loses pressure and the lungs, eyes and torso are hurt
  const decomp = condition(c, 'decompression');
  if (sev > 0 && !suited) {
    setCondition(c, 'decompression', decomp + DECOMP_PER_S * sev * dt);
    for (const id of ['lung_l', 'lung_r']) injure(c.body, id, DECOMP_INJURY_PER_S.lungs * sev * dt, 'vacuum');
    for (const id of ['eye_l', 'eye_r']) injure(c.body, id, DECOMP_INJURY_PER_S.eyes * sev * dt, 'vacuum');
    injure(c.body, 'torso', DECOMP_INJURY_PER_S.torso * sev * dt, 'vacuum');
  } else {
    setCondition(c, 'decompression', decomp - DECOMP_RECOVER_PER_S * dt);
  }
  // Suffocation is acute (SM6 phase 5). In vacuum the decompression covers it, so it does not rise there.
  const suf = condition(c, 'suffocation');
  if (bad > 0) {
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
  dropCarried(ship, sim.corpses, c);
  const id = Math.max(0, ...sim.corpses.map((k) => k.id)) + 1;
  sim.corpses.push({ id, name: c.name, cell: c.cell, age: 0 });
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
    const [x, y] = centroid(...parseCell(k));
    const [cx, cy] = centroid(...parseCell(c.cell));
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
    // Going to sleep: the suit is returned first, if a locker is within SUIT_SLEEP_RANGE squares (SM6 phase 6)
    if (c.suit !== null && !walk.unsafe?.has(c.cell)) {
      const a = findLocker(ship, sim, c, walk, 'doff');
      if (a !== null) {
        const [x, y] = centroid(...parseCell(a));
        const [cx, cy] = centroid(...parseCell(c.cell));
        if (Math.hypot(x - cx, y - cy) <= SUIT_SLEEP_RANGE) {
          c.action = { kind: 'suit', locker: a, mode: 'doff', done: 0 };
          c.path = [];
          c.progress = 0;
          return;
        }
      }
    }
    if (c.bunk !== null && c.cell === c.bunk) { sleepHere(c, c.bunk); return; }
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
  if ((condition(c, 'fever') >= FEVER_SEEK || injured(c.body)) && sick.size) {
    if (sick.has(c.cell)) { c.action = { kind: 'treat' }; return; }
    const p = findNearest(ship, c.cell, (k) => sick.has(k), walk);
    if (p && p.length) {
      c.path = p;
      c.action = { kind: 'walk', goal: 'sickbay', target: p[p.length - 1] };
      return;
    }
  }
  if (suitTask(ship, sim, c, walk)) return;
  // A job already in hand comes first (a carrier who was unconscious goes on with it)
  const mine = sim.jobs.find((j) => j.assignee === c.id);
  if (mine) { c.action = { kind: 'job', jobId: mine.id }; return; }
  if (c.searchWait > 0) return;
  if (!pickJob(ship, sim, c, walk)) {
    pickOrder(ship, sim, c, walk);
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
  const [cx, cy] = centroid(...parseCell(c.cell));
  const cands: { id: string; stand: string; d: number }[] = [];
  for (const [id, o] of ship.orders) {
    if (taken.has(id)) continue;
    const stand = orderStand(ship, o);
    if (stand === null) continue;
    const [x, y] = centroid(...parseCell(stand));
    cands.push({ id, stand, d: Math.hypot(x - cx, y - cy) });
  }
  cands.sort((a, b) => a.d - b.d);
  for (const k of cands.slice(0, 6)) {
    if (k.stand !== c.cell && findPath(ship, c.cell, k.stand, walk) === null) continue;
    c.action = { kind: 'order', id: k.id, done: 0, need: orderWork(ship, ship.orders.get(k.id)!) };
    return true;
  }
  // Something was waiting but none is reachable: look again in a few seconds (path searches are not free)
  if (cands.length) c.cooldown = RETRY_S;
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
  } else if (a.kind === 'suit') {
    suitStep(ship, sim, c, a, dt, walk);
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
function walkTo(ship: Ship, c: CrewMember, target: string, dt: number, walk: Walkable): WalkResult {
  if (c.cell === target) { c.path = []; c.progress = 0; return 'arrived'; }
  if (c.path.length === 0) {
    const p = findPath(ship, c.cell, target, walk);
    if (!p || !p.length) return 'blocked';
    c.path = p;
  }
  // The goal machine may be walked on in full (a bunk covers a whole square)
  const stepWalk: Walkable = { ...walk, goalAnchor: walk.occ.get(target) };
  c.progress += WALK_HOPS_PER_SEC * capacities(c.body, c.traits).moving * (isSuited(c) ? SUIT_WALK_FACTOR : 1)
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
  const skill = jobSkill(job);
  job.done += dt * skillSpeed(c.skills[skill]) * painSpeed(c.body) * (isSuited(c) ? SUIT_WORK_FACTOR : 1);
  c.skills[skill] += dt;
  if (job.done >= (job.work ?? WORK_S[job.kind])) {
    const finished = finishStage(ship, sim, sim, c, job, sim.notes);
    if (finished) c.action = null;
  }
}
