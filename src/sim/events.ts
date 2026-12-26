// Event director (SM6 phase 9). Spends a budget that grows with game days on five events (micrometeorite,
// cable damage, reactor fluctuation, algae die-off, clogged filter), paced so a run has quiet starts and gaps.
// Rules: docs/SM6/p09-event-director.md. Numbers are placeholders.

import { BROKEN_AT, DAY_SECONDS } from './constants';
import { levelOf } from './air';
import { igniteCells } from './fire';
import { addJob } from './jobs';
import { MACHINES } from './machines';
import { writeLog, roomName } from './log';
import { OUTER_PARTS } from './body';
import { injureWorn } from './items';
import { cellKey, centroid, edgeCells, parseCell, type Pt } from './grid';
import type { Ship } from './ship';
import type { SimState } from './world';

export type EventId = 'meteor' | 'cable' | 'reactor' | 'dieoff' | 'filter' | 'fire';
export const EVENT_IDS: EventId[] = ['meteor', 'cable', 'reactor', 'dieoff', 'filter', 'fire'];
export const EVENT_NAMES: Record<EventId, string> = {
  meteor: 'Micrometeorite', cable: 'Cable damage', reactor: 'Reactor fluctuation', dieoff: 'Algae die-off', filter: 'Clogged filter', fire: 'Fire',
};
export type Difficulty = 'calm' | 'normal' | 'hard';

/**
 * Director tuning per difficulty (spec §2). The budget values are the spec values times 1/4: at the spec values a
 * 30-day Normal run gives about 58 events, and at a third about 29, both above the 10 to 25 the spec asks for.
 */
interface Tuning { dayBudget: number; budgetCap: number; minGapS: number; quietDays: number; smallDays: number; fireChance: number }
const TUNING: Record<Difficulty, Tuning> = {
  calm: { dayBudget: 0.375, budgetCap: 3, minGapS: 30, quietDays: 2, smallDays: 4, fireChance: 0.25 },
  normal: { dayBudget: 0.75, budgetCap: 3.5, minGapS: 20, quietDays: 1, smallDays: 3, fireChance: 0.35 },
  hard: { dayBudget: 2.5, budgetCap: 7.5, minGapS: 12, quietDays: 1, smallDays: 2, fireChance: 0.5 },
};
/**
 * The budgets are per 60-second day, the length the rates were tuned for. Days are now longer (12 minutes), so the budget
 * accrues per real minute as before: the event rate per real minute stays the same, the number per game day rises.
 */
const TUNED_DAY_S = 60;
/** Sim seconds between two director checks (2 game hours) */
export const DIRECTOR_CHECK_S = 5;

const COST: Record<EventId, number> = { meteor: 2, cable: 1, reactor: 2, dieoff: 2, filter: 1, fire: 3 };
const WEIGHT: Record<EventId, number> = { meteor: 3, cable: 3, reactor: 2, dieoff: 2, filter: 2, fire: 1 };

/** Event details (spec §2) */
const METEOR_SPREAD = 3;
const SHRAPNEL_RADIUS = 2;
const SHRAPNEL_CHANCE = 0.5;
const METEOR_MACHINE_CHANCE = 0.3;
const METEOR_MACHINE_RADIUS = 2;
const CABLE_SPREAD = 3;
const CABLE_MAX = 4;
const DIE_OFF_CULTURE = 0.5;
const FILTER_MIN_CONDITION = 0.3;
/** Share of the remaining fluctuation a stabilize job removes */
export const STABILIZE_CUT = 0.5;
/** Condition a clogged recycler is set to (broken) */
export const FILTER_CONDITION = 0.15;
/** Stands for "never" in saves (JSON has no -Infinity) */
const NEVER = -1e9;
/** Chance that a cable-damage event also starts a fire (SM6 phase 10) */
const CABLE_FIRE_CHANCE = 0.15;
/** Oxygen (kPa) a room needs for an electrical fire (SM6 phase 10) */
export const FIRE_FAULT_MIN_O2 = 14;
/** Game day from which fires can start (spec §2: 0 before day 5) */
const FIRE_FIRST_DAY = 5;

export interface ActiveReactor { id: 'reactor'; anchor: string; until: number; factor: number; /** A stabilize job has finished on it */ stabilized?: boolean }
export interface HistoryEntry { t: number; id: EventId; room?: string }

/** Director state (SM6 phase 9). Saved in the roster. */
export interface DirectorState {
  difficulty: Difficulty;
  /** Off unless turned on (phase 11 sets it for new games; a debug toggle for now) */
  enabled: boolean;
  budget: number;
  nextCheck: number;
  lastEventAt: number;
  /** Sim time of the last step (set by the director; the power step reads reactor factors from it) */
  clock: number;
  history: HistoryEntry[];
  active: ActiveReactor[];
  /** The costly event the director is saving for (SM6 phase 12): cheaper events wait until the budget covers it */
  want: EventId | null;
}

/** A new director. Old saves (no director) start disabled, so they get no events until turned on. */
export function freshDirector(difficulty: Difficulty = 'normal', enabled = false): DirectorState {
  return { difficulty, enabled, budget: 0, nextCheck: 0, lastEventAt: NEVER, clock: 0, history: [], active: [], want: null };
}

/** Reads a saved director, filling in anything missing. */
export function loadDirector(d: unknown): DirectorState {
  if (!d || typeof d !== 'object') return freshDirector();
  const x = d as Partial<DirectorState>;
  const difficulty: Difficulty = x.difficulty === 'calm' || x.difficulty === 'hard' ? x.difficulty : 'normal';
  return {
    difficulty,
    enabled: x.enabled === true,
    budget: Number(x.budget ?? 0),
    nextCheck: Number(x.nextCheck ?? 0),
    lastEventAt: Number(x.lastEventAt ?? NEVER),
    clock: Number(x.clock ?? 0),
    want: EVENT_IDS.includes(x.want as EventId) ? (x.want as EventId) : null,
    history: Array.isArray(x.history) ? x.history : [],
    active: Array.isArray(x.active) ? x.active : [],
  };
}

/** The power factor of the reactor on `anchor` (1 when no fluctuation is running). */
export function reactorFactor(d: DirectorState | undefined, anchor: string): number {
  if (!d) return 1;
  let f = 1;
  for (const a of d.active) if (a.anchor === anchor && d.clock < a.until) f *= a.factor;
  return f;
}

/** A stabilize job on a reactor: removes STABILIZE_CUT of the remaining fluctuation. Returns false if none is running. */
export function stabilizeReactor(d: DirectorState | undefined, anchor: string): boolean {
  if (!d) return false;
  const a = d.active.find((x) => x.anchor === anchor && d.clock < x.until);
  if (!a) return false;
  a.until = d.clock + (a.until - d.clock) * (1 - STABILIZE_CUT);
  a.stabilized = true;
  return true;
}

/** One director step (spec §4.1). Called near the end of each simulation step. */
export function directorStep(ship: Ship, sim: SimState, dt: number): void {
  const d = sim.director;
  d.clock = sim.time;
  expireReactors(sim);
  if (!d.enabled) return;
  const t = TUNING[d.difficulty];
  d.budget = Math.min(t.budgetCap, d.budget + (t.dayBudget * dt) / TUNED_DAY_S);
  if (sim.time < d.nextCheck) return;
  d.nextCheck = sim.time + DIRECTOR_CHECK_S;
  const day = Math.floor(sim.time / DAY_SECONDS) + 1;
  if (day <= t.quietDays) return;
  if (sim.time - d.lastEventAt < t.minGapS) return;
  const smallOnly = day <= t.quietDays + t.smallDays;
  // Candidates ignore the budget: a costly event that is picked is saved for (SM6 phase 12), so cheap events cannot starve it
  const cands = EVENT_IDS.filter((id) => COST[id] <= t.budgetCap && (!smallOnly || COST[id] <= 1) && (id !== 'fire' || day >= FIRE_FIRST_DAY)
    && WEIGHT[id] > 0 && eligible(ship, sim, id));
  if (!cands.length) { d.want = null; return; }
  if (sim.rng() >= t.fireChance) return;
  if (!d.want || !cands.includes(d.want)) d.want = pickWeighted(cands, sim.rng);
  const id = d.want;
  if (COST[id] > d.budget) return; // saving
  d.want = null;
  d.budget -= COST[id];
  const res = runEvent(ship, sim, id, sim.rng);
  d.lastEventAt = sim.time;
  if (res) d.history.push({ t: Math.round(sim.time * 10) / 10, id, room: res.room });
}

/**
 * Fires an event now for the debug menu (spec §4.3): no budget, no gap; only "a valid target exists" is needed.
 * Returns false when there is no target.
 */
export function fireEvent(ship: Ship, sim: SimState, id: EventId): boolean {
  const res = runEvent(ship, sim, id, sim.rng);
  if (!res) return false;
  sim.director.history.push({ t: Math.round(sim.time * 10) / 10, id, room: res.room });
  return true;
}

/** Whether an event has a valid target now (spec §4.1 step 5). */
export function eligible(ship: Ship, sim: SimState, id: EventId): boolean {
  switch (id) {
    case 'meteor': return ship.breachCandidates().some((sq) => !sim.breaches.includes(sq));
    case 'cable': return [...ship.cables].some((k) => !ship.brokenCables.has(k));
    case 'reactor': return reactorsOk(ship).length > 0 && !sim.director.active.length;
    case 'dieoff': return ship.machineList().some((m) => m.type === 'algentank' && ship.cultureOf(m.anchor) > DIE_OFF_CULTURE);
    case 'filter': return recyclersOk(ship).length > 0;
    case 'fire': return fireTargets(ship, sim).length > 0;
  }
}

/** Runs an event. Returns the room it hit, or null when it has no target. */
function runEvent(ship: Ship, sim: SimState, id: EventId, rng: () => number): { room: string } | null {
  switch (id) {
    case 'meteor': return meteor(ship, sim, rng);
    case 'cable': return cable(ship, sim, rng);
    case 'reactor': return reactor(ship, sim, rng);
    case 'dieoff': return dieoff(ship, sim, rng);
    case 'filter': return filter(ship, sim, rng);
    case 'fire': return startFire(ship, sim, rng);
  }
}

function meteor(ship: Ship, sim: SimState, rng: () => number): { room: string } | null {
  const open = ship.breachCandidates().filter((sq) => !sim.breaches.includes(sq));
  if (!open.length) return null;
  const first = pick(open, rng);
  const mid0 = squareMid(first);
  // One breach, sometimes two or three, all near the first
  let extra = rng() < 0.4 ? 1 : 0;
  if (extra && rng() < 0.15) extra = 2;
  const near = open.filter((sq) => sq !== first && dist(squareMid(sq), mid0) <= METEOR_SPREAD);
  const edges = [first];
  for (let n = 0; n < extra && near.length; n++) {
    const i = Math.floor(rng() * near.length);
    edges.push(near[i]);
    near.splice(i, 1);
  }
  sim.breaches.push(...edges);
  sim.bursts = [...(sim.bursts ?? []), ...edges.map((sq) => ({ edge: ship.breachSide(sq), t: sim.time }))];
  markSeen(sim, 'seenBreaches', edges);
  const side = ship.breachSide(first);
  const room = roomName(ship, insideOf(ship, side));
  writeLog(sim, {
    cat: 'event', sev: 'danger', title: 'Micrometeorite strike', cell: insideOf(ship, side),
    text: `Micrometeorites hit the ${room}: ${edges.length} breach(es). Air is escaping.`,
  });
  // Shrapnel: living crew near a breach may be hit on one outer part
  for (const c of sim.crew) {
    if (c.state === 'dead') continue;
    const p = centroid(...parseCell(c.cell));
    const hit = edges.some((sq) => dist(p, squareMid(sq)) <= SHRAPNEL_RADIUS);
    if (!hit || rng() >= SHRAPNEL_CHANCE) continue;
    const ids = OUTER_PARTS.filter((id) => !c.body[id].missing);
    if (!ids.length) continue;
    const part = ids[Math.floor(rng() * ids.length)];
    injureWorn(sim, c, part, 0.1 + 0.2 * rng(), 'debris');
    writeLog(sim, { cat: 'event', sev: 'warn', title: `${c.name} hit`, crew: c.id, text: `${c.name} was hit by debris (${part.replace('_', ' ')}).` });
  }
  // Machine damage near the first breach
  if (rng() < METEOR_MACHINE_CHANCE) {
    const near2 = ship.machineList().filter((m) => dist(centroid(...parseCell(m.anchor)), mid0) <= METEOR_MACHINE_RADIUS);
    if (near2.length) {
      const m = pick(near2, rng);
      const left = Math.max(0, ship.conditionOf(m.anchor) - (0.3 + 0.3 * rng()));
      ship.setCondition(m.anchor, left);
      const name = MACHINES[m.type].name;
      writeLog(sim, { cat: 'event', sev: 'warn', title: `${name} damaged`, cell: m.anchor, text: `Debris damaged the ${name} (${Math.round(left * 100)}% left).` });
    }
  }
  return { room };
}

function cable(ship: Ship, sim: SimState, rng: () => number): { room: string } | null {
  const intact = [...ship.cables].filter((k) => !ship.brokenCables.has(k));
  if (!intact.length) return null;
  const first = pick(intact, rng);
  const count = 1 + Math.floor(rng() * CABLE_MAX);
  const c0 = centroid(...parseCell(first));
  const near = intact
    .filter((k) => k !== first && dist(centroid(...parseCell(k)), c0) <= CABLE_SPREAD)
    .sort((a, b) => dist(centroid(...parseCell(a)), c0) - dist(centroid(...parseCell(b)), c0));
  const cut = [first, ...near.slice(0, count - 1)];
  for (const k of cut) ship.setCableBroken(k, true);
  // A cable can start a fire in a room with enough O2 (SM6 phase 10)
  const fr = ship.roomAt(first);
  if (fr && levelOf(sim, 'o2', fr.anchor, fr.cells.length) >= FIRE_FAULT_MIN_O2 && rng() < CABLE_FIRE_CHANCE) {
    igniteCells(sim, [first]);
    writeLog(sim, { cat: 'event', sev: 'danger', title: 'Fire', cell: first, text: 'Sparks from a damaged cable started a fire in the ' + roomName(ship, first) + '.' });
  }
  markSeen(sim, 'seenCut', cut);
  const room = roomName(ship, first);
  writeLog(sim, { cat: 'event', sev: 'warn', title: 'Cable damage', cell: first, text: `${cut.length} cable(s) were damaged in the ${room}.` });
  return { room };
}

function reactor(ship: Ship, sim: SimState, rng: () => number): { room: string } | null {
  const rs = reactorsOk(ship);
  if (!rs.length) return null;
  const m = pick(rs, rng);
  const factor = 0.6 + 0.25 * rng(); // milder than 0.4 to 0.7 (SM6 phase 12): the example ship already runs short of power
  const duration = 5 + 10 * rng();
  sim.director.active.push({ id: 'reactor', anchor: m.anchor, until: sim.time + duration, factor });
  addJob(sim.jobs, { kind: 'stabilize', cell: m.anchor, to: null });
  const hours = Math.round(duration / (DAY_SECONDS / 24));
  const room = roomName(ship, m.anchor);
  writeLog(sim, {
    cat: 'event', sev: 'danger', title: 'Reactor fluctuation', cell: m.anchor,
    text: `The reactor's output dropped to ${Math.round(factor * 100)}% for about ${hours} hours.`,
  });
  return { room };
}

function dieoff(ship: Ship, sim: SimState, rng: () => number): { room: string } | null {
  const tanks = ship.machineList().filter((m) => m.type === 'algentank' && ship.cultureOf(m.anchor) > DIE_OFF_CULTURE);
  if (!tanks.length) return null;
  const m = pick(tanks, rng);
  ship.setCulture(m.anchor, 0);
  const room = roomName(ship, m.anchor);
  writeLog(sim, { cat: 'event', sev: 'danger', title: 'Algae die-off', cell: m.anchor, text: `The algae culture in the ${room} died. Reseeding needs 5 biomass.` });
  return { room };
}

function filter(ship: Ship, sim: SimState, rng: () => number): { room: string } | null {
  const rs = recyclersOk(ship);
  if (!rs.length) return null;
  const m = pick(rs, rng);
  ship.setCondition(m.anchor, FILTER_CONDITION);
  const room = roomName(ship, m.anchor);
  writeLog(sim, { cat: 'event', sev: 'warn', title: 'Clogged filter', cell: m.anchor, text: "The recycler's filter clogged: it stopped and needs a repair." });
  return { room };
}

/** Reactors that can fluctuate: running and not broken. */
function reactorsOk(ship: Ship) {
  return ship.machineList().filter((m) => m.type === 'reaktor' && m.state === 'aktiv' && ship.conditionOf(m.anchor) > BROKEN_AT);
}

/** Recyclers that can clog: running and in fair condition. */
function recyclersOk(ship: Ship) {
  return ship.machineList().filter((m) => m.type === 'aufbereiter' && m.state === 'aktiv' && ship.conditionOf(m.anchor) > FILTER_MIN_CONDITION);
}

/** Ends fluctuations that are over: removes their unassigned stabilize jobs and logs the end. */
function expireReactors(sim: SimState): void {
  const d = sim.director;
  for (const a of [...d.active]) {
    if (sim.time < a.until) continue;
    d.active.splice(d.active.indexOf(a), 1);
    for (let i = sim.jobs.length - 1; i >= 0; i--) {
      const j = sim.jobs[i];
      if (j.kind === 'stabilize' && j.cell === a.anchor && j.assignee === null) sim.jobs.splice(i, 1);
    }
    writeLog(sim, { cat: 'event', sev: 'info', title: 'Reactor stable', cell: a.anchor, text: 'The reactor is back at full output.' });
  }
}

/** Marks the edges or cables of an event as already seen, so the change logger does not write them again. */
function markSeen(sim: SimState, key: 'seenBreaches' | 'seenCut', items: string[]): void {
  const s = sim as SimState & Record<'seenBreaches' | 'seenCut', string[] | undefined>;
  s[key] = [...(s[key] ?? []), ...items];
}

/** The floor triangle on the inside of an edge (the one that is floor). */
function insideOf(ship: Ship, edge: string): string {
  const [p, q] = edgeCells(edge);
  const a = cellKey(...p);
  return ship.floor.has(a) ? a : cellKey(...q);
}

/** The centre of a square (given as "i,j"). */
function squareMid(sq: string): Pt {
  const [i, j] = sq.split(',').map(Number);
  return [i + 0.5, j + 0.5];
}

function dist(p: Pt, q: Pt): number {
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
}

function pick<T>(list: T[], rng: () => number): T {
  return list[Math.floor(rng() * list.length)];
}

function pickWeighted(ids: EventId[], rng: () => number): EventId {
  const total = ids.reduce((s, id) => s + WEIGHT[id], 0);
  let r = rng() * total;
  for (const id of ids) {
    r -= WEIGHT[id];
    if (r < 0) return id;
  }
  return ids[ids.length - 1];
}

/** Machines that can catch fire: active, powered, not broken, in a room with enough O2 (SM6 phase 10, spec §4.1). */
function fireTargets(ship: Ship, sim: SimState): { m: ReturnType<Ship['machineList']>[number]; room: string }[] {
  const out: { m: ReturnType<Ship['machineList']>[number]; room: string }[] = [];
  for (const m of ship.machineList()) {
    if (m.state !== 'aktiv' || !sim.powered.has(m.anchor) || ship.conditionOf(m.anchor) <= BROKEN_AT) continue;
    const room = ship.roomAt(m.anchor);
    if (!room || levelOf(sim, 'o2', room.anchor, room.cells.length) < FIRE_FAULT_MIN_O2) continue;
    out.push({ m, room: room.anchor });
  }
  return out;
}

/** Starts a fire on a machine, chosen by load times wear (busy, worn machines start most fires). */
function startFire(ship: Ship, sim: SimState, rng: () => number): { room: string } | null {
  const cands = fireTargets(ship, sim);
  if (!cands.length) return null;
  const w = cands.map((c) => Math.max(0.5, MACHINES[c.m.type].act) * (1.5 - ship.conditionOf(c.m.anchor)));
  let r = rng() * w.reduce((s, x) => s + x, 0);
  let pick = cands[cands.length - 1];
  for (let i = 0; i < cands.length; i++) {
    r -= w[i];
    if (r <= 0) { pick = cands[i]; break; }
  }
  igniteCells(sim, pick.m.cells);
  writeLog(sim, {
    cat: 'event', sev: 'danger', title: 'Fire', cell: pick.m.anchor,
    text: 'A fire broke out at the ' + MACHINES[pick.m.type].name + ' in the ' + roomName(ship, pick.m.anchor) + '.',
  });
  return { room: pick.room };
}
