// Crew: needs, conditions, consciousness, simple behaviour, death and corpses (M5a).
// Rules: docs/Crew mechanics.md, sections 1, 3, 4 and 6. Numbers are placeholders.
//
// Per step, each living crew member: breathes from their room, needs fall, conditions rise or fall,
// consciousness is checked, and then the current action runs or a new one is chosen.
// Needs are per game day; action times are in game time; walking speed is in triangle hops per real second.

import { AIR_PER_PERSON_DAY, DAY_SECONDS, FOOD_PER_PERSON_DAY, WATER_PER_PERSON_DAY } from './constants';
import { capacities, freshBody, type Body, vitalDestroyed } from './body';
import { canStep, findNearest, findPath, type Walkable } from './path';
import { cellKey, EDGE_INDICES, edgeKey, neighbor, parseCell } from './grid';
import type { Ship } from './ship';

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
/** Air value below which breathing gets harder */
export const HYPOXIA_AIR = 50;
/** Triangle hops per real second at full moving capacity (about 3 squares per second) */
const WALK_HOPS_PER_SEC = 6;
/** Seconds to wait before a failed walk is tried again */
const RETRY_S = 5;
const DECAY_STAGES = ['fresh', 'bloated', 'rotting', 'skeletal'];

export type CrewState = 'awake' | 'asleep' | 'unconscious' | 'dead';
export type ConditionId = 'malnourished' | 'dehydrated' | 'hypoxia' | 'sleepDeprived';
export interface Condition { id: ConditionId; severity: number }

export type Action =
  | { kind: 'walk'; goal: 'bunk' | 'air'; target: string }
  | { kind: 'eat'; left: number }
  | { kind: 'drink'; left: number }
  | { kind: 'sleep'; bunk: string | null };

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
}

export interface Corpse {
  id: number;
  name: string;
  /** Triangle where the crew member died */
  cell: string;
  /** Seconds since death */
  age: number;
}

/** The parts of the simulation state the crew reads and changes. */
export interface CrewStock {
  air: Record<string, number>;
  food: number;
  water: number;
  wastewater: number;
  crew: CrewMember[];
  corpses: Corpse[];
  rng: () => number;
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
    food: 1, water: 1, rest: 1, conditions: [], body: freshBody(), cooldown: 0,
  };
}

/** The crew and the corpses of a ship. Stored with the ship, so it is saved and kept across undo. */
export interface CrewRoster {
  crew: CrewMember[];
  corpses: Corpse[];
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
  return { crew, corpses: [] };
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

/** One simulation step for all crew members and corpses. Mutates the crew, corpses, air and stocks. */
export function stepCrew(ship: Ship, sim: CrewStock, dt: number, closedDoors: Set<string>): void {
  const walk: Walkable = { closedDoors, occ: ship.derive().occ };
  for (const c of sim.crew) {
    if (!isAlive(c)) continue;
    breathe(ship, sim, c, dt);
    needsAndConditions(c, sim, dt);
    if (!isAlive(c)) { die(sim, c); continue; }
    consciousness(c, sim.rng, dt);
    runAction(ship, sim, c, dt, walk);
  }
  for (const corpse of sim.corpses) corpse.age += dt;
}

/**
 * A living crew member takes air from the triangles of their room. The total use over the ship equals
 * AIR_PER_PERSON_DAY per person and day, so the ship's average falls by that much (as before M5a).
 */
function breathe(ship: Ship, sim: CrewStock, c: CrewMember, dt: number): void {
  const room = ship.roomAt(c.cell)?.cells ?? [c.cell];
  const total = (AIR_PER_PERSON_DAY * ship.floor.size * dt) / DAY_SECONDS;
  const each = total / room.length;
  for (const k of room) if (sim.air[k] !== undefined) sim.air[k] = Math.max(0, sim.air[k] - each);
}

function needsAndConditions(c: CrewMember, sim: CrewStock, dt: number): void {
  const b = capacities(c.body);
  c.food = clamp01(c.food - perDay(FOOD_FALL_PER_DAY, dt));
  c.water = clamp01(c.water - perDay(WATER_FALL_PER_DAY, dt));
  if (c.state === 'asleep') {
    const bunk = c.action?.kind === 'sleep' && c.action.bunk !== null;
    c.rest = clamp01(c.rest + perDay(bunk ? REST_GAIN_BUNK_PER_DAY : REST_GAIN_FLOOR_PER_DAY, dt));
  } else if (c.state === 'unconscious') {
    c.rest = clamp01(c.rest + perDay(REST_GAIN_FLOOR_PER_DAY, dt));
  } else {
    c.rest = clamp01(c.rest - perDay(REST_FALL_PER_DAY, dt));
  }

  // Malnourished: rises while there is no food, falls once there is
  const mal = condition(c, 'malnourished');
  setCondition(c, 'malnourished', c.food <= 0 ? mal + perDay(0.2, dt) : mal - perDay(0.5, dt));
  // Dehydrated: rises while there is no water, falls once there is
  const deh = condition(c, 'dehydrated');
  setCondition(c, 'dehydrated', c.water <= 0 ? deh + perDay(0.4, dt) : deh - perDay(0.8, dt));
  // Hypoxia: rises where the air is below HYPOXIA_AIR, faster the less air and the less breathing capacity
  const air = sim.air[c.cell] ?? 100;
  const hyp = condition(c, 'hypoxia');
  setCondition(c, 'hypoxia', air < HYPOXIA_AIR
    ? hyp + perDay(24 * (1 - air / HYPOXIA_AIR) * (2 - b.breathing), dt)
    : hyp - perDay(6, dt));
  // Sleep deprived: shown once rest is below half
  setCondition(c, 'sleepDeprived', c.rest < 0.5 ? 1 - c.rest : 0);

  const fatal = condition(c, 'malnourished') >= 1 || condition(c, 'dehydrated') >= 1
    || condition(c, 'hypoxia') >= 1 || vitalDestroyed(c.body);
  if (fatal) c.state = 'dead';
}

function goUnconscious(c: CrewMember): void {
  c.state = 'unconscious';
  c.action = null;
  c.path = [];
  c.progress = 0;
}

/** Unconsciousness from low consciousness (hypoxia) and from sleep deprivation. */
function consciousness(c: CrewMember, rng: () => number, dt: number): void {
  const cons = capacities(c.body).consciousness * (1 - 0.8 * condition(c, 'hypoxia'));
  if (c.state !== 'unconscious' && cons < 0.1) { goUnconscious(c); return; }
  if (c.state === 'unconscious') {
    if (cons >= 0.3 && c.rest >= 0.5) c.state = 'awake';
    return;
  }
  if (c.state === 'awake' && c.rest < PASS_OUT_REST) {
    // No chance above PASS_OUT_REST, rising linearly to one per game hour at empty rest
    const perHour = (PASS_OUT_REST - c.rest) / PASS_OUT_REST;
    if (rng() < (perHour * dt) / HOUR) goUnconscious(c);
  }
}

function die(sim: CrewStock, c: CrewMember): void {
  c.state = 'dead';
  c.action = null;
  c.path = [];
  const id = Math.max(0, ...sim.corpses.map((k) => k.id)) + 1;
  sim.corpses.push({ id, name: c.name, cell: c.cell, age: 0 });
}

/** Chooses what to do next, by urgency: air, water, food, then rest. */
function decide(ship: Ship, sim: CrewStock, c: CrewMember, walk: Walkable): void {
  const air = sim.air[c.cell] ?? 100;
  if (air < HYPOXIA_AIR) {
    const p = findNearest(ship, c.cell, (k) => (sim.air[k] ?? 100) >= HYPOXIA_AIR + 10, walk);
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
  }
}

function sleepHere(c: CrewMember, bunk: string | null): void {
  c.state = 'asleep';
  c.action = { kind: 'sleep', bunk };
}

function runAction(ship: Ship, sim: CrewStock, c: CrewMember, dt: number, walk: Walkable): void {
  if (c.state === 'unconscious' || c.state === 'dead') return;
  if (c.action === null) {
    if (c.cooldown > 0) { c.cooldown -= dt; return; }
    decide(ship, sim, c, walk);
    if (c.action === null) return;
  }
  const a = c.action!;
  if (a.kind === 'walk') {
    walkStep(ship, c, a, dt, walk);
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

function walkStep(ship: Ship, c: CrewMember, a: Extract<Action, { kind: 'walk' }>, dt: number, walk: Walkable): void {
  if (c.path.length === 0) {
    if (c.cell === a.target) { arrive(c, a); return; }
    const p = findPath(ship, c.cell, a.target, walk);
    if (!p || !p.length) { c.action = null; c.cooldown = RETRY_S; return; }
    c.path = p;
  }
  // The goal machine may be walked on in full (a bunk covers a whole square)
  const stepWalk: Walkable = { ...walk, goalAnchor: walk.occ.get(a.target) };
  c.progress += WALK_HOPS_PER_SEC * capacities(c.body).moving * dt;
  while (c.progress >= 1 && c.path.length) {
    const next = c.path[0];
    const edge = edgeBetween(c.cell, next);
    if (edge === null || !canStep(ship, c.cell, next, edge, stepWalk)) {
      // A door closed or the way is blocked: plan again on the next step
      c.path = [];
      c.progress = 0;
      return;
    }
    c.cell = next;
    c.path.shift();
    c.progress -= 1;
  }
  if (c.path.length === 0 && c.cell === a.target) arrive(c, a);
}

function arrive(c: CrewMember, a: Extract<Action, { kind: 'walk' }>): void {
  c.path = [];
  c.progress = 0;
  if (a.goal === 'bunk') sleepHere(c, a.target);
  else c.action = null;
}
